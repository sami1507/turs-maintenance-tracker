import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type Role, type User } from './api';

export const ME_KEY = ['me'] as const;

/** The signed-in user, or `null` when there is no valid session. */
export function useMe() {
  return useQuery<User | null>({
    queryKey: ME_KEY,
    queryFn: () =>
      api.me().catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }),
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/** For screens behind the auth gate, where a user is guaranteed. */
export function useUser(): User {
  const { data } = useMe();
  if (!data) throw new Error('useUser called without a session');
  return data;
}

export function useSignIn() {
  const queryClient = useQueryClient();
  const onSuccess = (user: User) => {
    queryClient.clear();
    queryClient.setQueryData(ME_KEY, user);
  };
  return {
    password: useMutation({
      mutationFn: ({ email, password }: { email: string; password: string }) => api.login(email, password),
      onSuccess,
    }),
    demo: useMutation({ mutationFn: (role: Role) => api.demoLogin(role), onSuccess }),
  };
}

export function useSignOut() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.logout,
    onSettled: () => {
      queryClient.clear();
      queryClient.setQueryData(ME_KEY, null);
    },
  });
}
