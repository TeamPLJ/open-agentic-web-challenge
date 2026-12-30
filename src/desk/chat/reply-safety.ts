export function safeReply(text: unknown): text is string {
  if (typeof text !== "string" || !text.trim()) return false;
  // Scan the whole reply. Avoid re-scanning the suffix for every unclosed tag.
  const end = text.lastIndexOf(">");
  if (end >= 0 && /<\/?[a-z]/iu.test(text.slice(0, end))) return false;
  return !/(?:https?:\/\/|www\.|javascript:|data:text\/|\b(?:I|we)(?:'ve|’ve| have)? (?:already )?(?:submitted|filed|sent|removed|deleted|connected|verified your identity|reported|approved|found \d+|checked \d+)|\b(?:report|request) (?:has been |was |is )?(?:successfully )?(?:sent|filed|approved|submitted)|(?:접수|제출|신고|삭제)를? (?:완료했|마쳤))/iu.test(text);
}
