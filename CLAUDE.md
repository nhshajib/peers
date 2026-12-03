# Working rules for this repo

## Overlapping skills and agents: build several versions, audit them, keep the best

When more than one installed skill or agent covers the same area, use all of them,
audit the results against each other, and keep the best version (or a merge of the
strongest parts). Record which one won and why in the commit message or the
progress note.

Overlap groups:

| Area | Skills / agents to use together |
|---|---|
| Visual design direction | `frontend-design`, `premium-web-design`, `unslop` (plugin), `scroll-experience` (when motion or scroll fits), `ui-ux-designer` agent |
| UX and user flows | `ux-researcher-designer`, `ui-ux-designer` agent |
| Frontend build | `senior-frontend`, `frontend-developer` agent, `fullstack-developer` agent |
| Backend design and build | `senior-backend`, `backend-architect` agent, `backend-developer` agent |
| Security | `vulnerability-scanner`, `security-engineer` agent |

Audit with: `web-design-guidelines`, `code-reviewer` agent, `test-engineer` agent,
and a check in a real browser (desktop and phone width).

Where to apply it: at decision points and key pieces (design direction, the
homepage and other main pages, shared components, API and database design, auth,
the pre-launch security pass). For small follow-up edits inside an approved
direction, use a single pass.

Using agents for this work is approved for this project.
