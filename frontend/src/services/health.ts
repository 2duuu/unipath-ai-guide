/** Whether the server answers. Nothing about the student is sent. */
export async function isServerAwake(signal: AbortSignal): Promise<boolean> {
  try {
    const response = await fetch(`${import.meta.env.VITE_API_BASE_URL || ''}/api/health`, { signal });
    return response.ok;
  } catch {
    return false;
  }
}
