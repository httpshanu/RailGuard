export function maskPassengerName(fullName: string): string {
  const words = fullName
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (words.length === 0) {
    return '***';
  }

  return words
    .map((word) => {
      const first = word.charAt(0).toUpperCase();
      return `${first}***`;
    })
    .join(' ');
}
