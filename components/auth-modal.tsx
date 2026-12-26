'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { useEffect, useRef, useState } from 'react';
import { LoginMethodPanel } from '@/components/login-method-panel';
import { clearAuthIntent, watchAuthModal } from '@/lib/auth-intent';

export function AuthModal() {
  const [open, setOpen] = useState(false);
  const [projectTitle, setProjectTitle] = useState('');
  const trigger = useRef<HTMLElement | null>(null);

  useEffect(() => {
    return watchAuthModal(intent => {
      setProjectTitle(intent?.type === 'add-project' && typeof intent.contextTitle === 'string' ? intent.contextTitle : '');
      trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setOpen(true);
    });
  }, []);

  function cancel() {
    clearAuthIntent();
    setOpen(false);
  }

  return (
    <Dialog.Root open={open} onOpenChange={next => { if (!next) cancel(); }}>
      <Dialog.Portal>
        <Dialog.Overlay data-auth-shade="" className="fixed inset-0 z-[90] bg-[#0c2729]/35 backdrop-blur-[5px]" />
        <Dialog.Content data-auth-panel=""
          className="fixed bottom-0 left-1/2 z-[91] max-h-[95dvh] w-full max-w-[456px] -translate-x-1/2 overflow-y-auto overscroll-contain rounded-t-[24px] bg-white shadow-2xl outline-none sm:bottom-auto sm:top-1/2 sm:w-[calc(100%-3rem)] sm:-translate-y-1/2 sm:rounded-[24px]"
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
          <LoginMethodPanel projectTitle={projectTitle} onClose={cancel} onSuccess={() => setOpen(false)} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
