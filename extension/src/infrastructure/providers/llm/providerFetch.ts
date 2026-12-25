// Gemini (OpenAI-совместимый адрес) отдаёт ошибки массивом: [{"error": {...}}]. OpenAI SDK
// такой ответ не разбирает и показывает «400 status code (no body)» — настоящая причина
// (например, «User location is not supported») теряется. Разворачиваем массив в объект.

export async function unwrapArrayErrors(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const response = await fetch(input, init);
  if (response.ok) return response;
  const text = await response.clone().text().catch(() => '');
  try {
    const parsed: unknown = JSON.parse(text);
    if (Array.isArray(parsed) && parsed.length > 0 && typeof parsed[0] === 'object' && parsed[0] !== null && 'error' in parsed[0]) {
      const headers = new Headers(response.headers);
      headers.set('content-type', 'application/json');
      headers.delete('content-length');
      return new Response(JSON.stringify(parsed[0]), { status: response.status, statusText: response.statusText, headers });
    }
  } catch {
    // не JSON — отдаём как есть
  }
  return response;
}

/** Ответ «ключ неверный» у Gemini приходит кодом 400: «API key not valid», «Invalid Auth key». */
export function isBadKeyMessage(message: string): boolean {
  return /api[ _-]?key not valid|valid api[ _-]?key|invalid (api|auth)[ _-]?key|invalid authorization|authorization header/i.test(message);
}

/** Провайдер недоступен из страны пользователя (Gemini без VPN). */
export function isLocationBlocked(message: string): boolean {
  return /location is not supported|not available in your (country|region)|unsupported (country|region|location)|FAILED_PRECONDITION/i.test(message);
}
