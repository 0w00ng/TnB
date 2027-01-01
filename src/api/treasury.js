export const base = "/api/treasury";
export async function request(path, data, signal) {
  const response = await fetch(
    base + path,
    data
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ requestId: crypto.randomUUID(), ...data }),
        }
      : { cache: "no-store", signal },
  );
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), { status: response.status });
  return result;
}
