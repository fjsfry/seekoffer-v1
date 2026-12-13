'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { useEffect, useRef, useState } from 'react';
import { LoginMethodPanel } from '@/components/login-method-panel';
import { clearAuthIntent, watchAuthModal } from '@/lib/auth-intent';

export function AuthModal() {
  const [open, setOpen] = useState(false);
  const [isMobile, setMobile] = useState(false);
  const trigger = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const media = window.matchMedia('(max-width: 767px)');
    const resize = () => setMobile(media.matches);
    resize();
    media.addEventListener('change', resize);
    const unsubscribe = watchAuthModal(() => {
      trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setOpen(true);
    });
    return () => { unsubscribe(); media.removeEventListener('change', resize); };
  }, []);

  function cancel() {
    clearAuthIntent();
    setOpen(false);
  }

  return (
    <Dialog.Root open={open} onOpenChange={next => { if (!next) cancel(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-slate-900/25 backdrop-blur-xl" />
        <Dialog.Content
          className="fixed bottom-0 left-1/2 z-[91] max-h-[96dvh] w-full max-w-[1120px] -translate-x-1/2 overflow-y-auto outline-none sm:bottom-auto sm:top-1/2 sm:w-[calc(100%-3rem)] sm:-translate-y-1/2 sm:rounded-[30px]"
          aria-describedby={undefined}
          onOpenAutoFocus={event => {
            const input = (event.currentTarget as HTMLElement).querySelector<HTMLInputElement>('input[autocomplete=email]');
            if (input) { event.preventDefault(); input.focus({ preventScroll: true }); }
          }}
          onCloseAutoFocus={event => {
            event.preventDefault();
            if (trigger.current?.isConnected) trigger.current.focus({ preventScroll: true });
          }}
        >
          <Dialog.Title className="sr-only">登录或注册寻鹿账号</Dialog.Title>
          <LoginMethodPanel mode={isMobile ? 'popover' : 'modal'} onClose={cancel} onSuccess={() => setOpen(false)} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
