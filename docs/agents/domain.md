# Domain Docs

How the engineering skills should consume this repo's domain documentation.

## Before exploring, read these

- **`GLOSSARY.md`** at the repo root
- **`docs/adr/`**: ADRs that touch the area you're about to work in

If any of these files don't exist, proceed silently. `/domain-modeling` creates them lazily when terms or decisions are actually resolved.

## File structure (single-context)

- `/GLOSSARY.md`
- `/docs/adr/`

## Use the glossary's vocabulary

Use the term as defined in `GLOSSARY.md` when naming a domain concept. If the concept you need isn't in the glossary yet, note it for `/domain-modeling`.

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly:

> _Contradicts ADR-0007 (...), but worth reopening because…_
