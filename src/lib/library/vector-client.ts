export async function vectorAction<T = Record<string,unknown>>(command:Record<string,unknown>):Promise<T> {
  const response = await fetch('/api/vector',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(command)});
  const result = await response.json();
  if (!response.ok) throw new Error(result.message ?? 'Действие не выполнено.');
  return result as T;
}
