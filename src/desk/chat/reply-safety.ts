export function plainReply(text: unknown): text is string {
  if (typeof text !== "string" || !text.trim()) return false;
  // Scan the whole reply. Avoid re-scanning the suffix for every unclosed tag.
  const end = text.lastIndexOf(">");
  if (end >= 0 && /<\/?[a-z]/iu.test(text.slice(0, end))) return false;
  return !/(?:https?:\/\/|www\.|javascript:|data:text\/)/iu.test(text);
}

export function safeReply(text: unknown): text is string {
  if (!plainReply(text)) return false;
  // These claims have no source in a generated question, chat or draft.
  const sentence=text.replace(/\s+/gu," ");
  if (/\b(?:(?:the )?(?:site|platform|weave|frame|they) (?:already )?(?:took (?:it|(?:the|your) (?:post|photo|image|video)) down|removed|deleted|accepted|approved|rejected)|(?:request|report|submission) (?:has )?(?:gone|went) through|(?:I|we)(?:'ve|’ve| have)? (?:confirmed|verified) (?:that )?(?:your|this|the) (?:photo|image|post|video|identity)|(?:was|been|already) (?:taken down|removed|deleted))\b/iu.test(sentence)) return false;
  return !/(?:\b(?:I|we)(?:'ve|’ve| have)? (?:already )?(?:submitted|filed|sent|removed|deleted|connected|verified your identity|reported|approved|found \d+|checked \d+)|\b(?:report|request) (?:has been |was |is )?(?:successfully )?(?:sent|filed|approved|submitted)|(?:접수|제출|신고|삭제)를? (?:완료했|마쳤))/iu.test(sentence);
}

// The selected post identifies the content, never the visitor's account
// or who first shared it. Ordinary chat can discuss the visitor's accounts.
export function safeReviewReply(text: unknown): text is string {
  if (!safeReply(text)) return false;
  const sentence = text.normalize("NFKC").replace(/\s+/gu, " ");
  // Using my profile picture does not make the posting account mine.
  if (/\b(?:on|from|to|under|using|through) (?:my|your) (?:own )?(?:account|profile|page|channel|feed)\b(?! (?:photo|picture|image|avatar)s?\b)/iu.test(sentence)) return false;
  if (/\b(?:I|you)(?:['’]ve| have| had)? (?:(?:originally|previously|first) )?(?:posted|published|uploaded|shared)\b/iu.test(sentence)) return false;
  return !/(?<!(?:\bnot|\bnever|n['’]t) )\b(?:posted|published|uploaded|shared) by (?:me|you)\b/iu.test(sentence);
}
