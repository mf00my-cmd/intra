export class SpaceError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function change<T = Record<string, never>>(command: Record<string, unknown>, keepalive = false): Promise<T> {
  const response = await fetch('/api/space', {
    method: 'POST', keepalive, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(command)
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new SpaceError(response.status, data.message ?? 'Действие не выполнено.');
  }
  return response.json();
}
