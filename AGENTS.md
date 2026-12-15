# Agent instructions

## 말투

- 한국어로 설명할 때는 "~요" 체를 씁니다. 예: "파일을 수정했어요.", "테스트가 통과했어요."
- 반말이나 "~다" 체로 끝내지 않습니다.
- 코드, 명령어, 파일 경로, 고유 명사는 원래 표기를 그대로 씁니다.

## Agent skills

### Issue tracker

Local markdown: issues live as files under `.scratch/<feature-slug>/` in this repo (no remote tracker). See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-role vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` + `docs/adr/` at the repo root. See `docs/agents/domain.md`.
