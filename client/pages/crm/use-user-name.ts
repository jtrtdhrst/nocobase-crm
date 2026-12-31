import { useApiClient } from '@nocobase/app-client';
import { useCan } from '@nocobase/app-plugin-authorization/client';
import { UsersClient } from '@nocobase/app-plugin-users/client/user-client';
import { useEffect, useState } from 'react';

/**
 * The signed-in person's name for an id, when they may read users; otherwise
 * nothing. The id itself is never shown as a name.
 */
export function useUserName(id: string | undefined): string | undefined {
  const api = useApiClient();
  const userRead = useCan({
    resource: { type: 'user', id: '*' },
    action: 'read',
  });
  const [name, setName] = useState<string>();
  useEffect(() => {
    if (!id || !userRead.can) return;
    let active = true;
    void new UsersClient(api)
      .listScopeCandidates({ ids: [id] })
      .then((page) => {
        if (active)
          setName(page.items.find((person) => person.id === id)?.name);
      })
      .catch(() => {
        // A missing name is not an error: the field falls back to a dash.
      });
    return () => {
      active = false;
    };
  }, [api, id, userRead.can]);
  return name;
}
