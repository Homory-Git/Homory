export function fetchJson(url, options) {
  return fetch(url, options).then((response) => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  });
}
