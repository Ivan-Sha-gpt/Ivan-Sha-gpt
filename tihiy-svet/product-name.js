// Убираем только оформление названия: кавычки и родовое слово перед
// целиком заключённой в кавычки моделью. Никакого поиска по подстроке.
export function extractProductName(value) {
  const text = value.normalize('NFKC').trim().replace(/\s+/gu, ' ');
  const quoted = text.match(/^(?:(?:лампа|лампы|лампу|светильник|светильники|светильника)\s+)?(?:«([^«»]+)»|"([^"\n]+)"|“([^“”]+)”)$/iu);
  return quoted ? (quoted[1] ?? quoted[2] ?? quoted[3]).trim() : text;
}
export const normalizeProductName = value => extractProductName(value).toLocaleLowerCase('ru');
