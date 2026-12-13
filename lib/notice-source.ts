import generatedNoticeProjects from '@/data/baoyantongzhi-notices-2026.json';
import type { PublicNoticeProject } from '@/lib/application-model';

const generatedProjects = (generatedNoticeProjects as PublicNoticeProject[]).filter(Boolean);

export const baseNoticeProjects: PublicNoticeProject[] = generatedProjects;

export * from './notice-taxonomy';
