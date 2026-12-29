import { useQuery } from '@tanstack/react-query';
import { get } from './api.js';
import { useAuth } from './auth.jsx';

export const useMembers = () => {
  const { can } = useAuth();
  return useQuery({ queryKey: ['members'], queryFn: () => get('/org/members'), enabled: can('members:read') });
};

export const useUsage = () => {
  const { can } = useAuth();
  return useQuery({ queryKey: ['usage'], queryFn: () => get('/usage'), enabled: can('usage:read') });
};

export const useProjectOptions = () => useQuery({ queryKey: ['projects', 'options'], queryFn: () => get('/projects?limit=100') });

// Plan-limit failures already open the global upgrade dialog, so only toast the rest.
export const toastError = (toast) => (e) => {
  if (e.code === 'PLAN_LIMIT_REACHED' || e.code === 'API_LIMIT_EXCEEDED') return;
  toast({ tone: 'error', title: e.message });
};
