# Connecting Claude to Xemxao Engineer HQ (MCP Server)

Xemxao Engineer HQ exposes a built-in **Model Context Protocol (MCP)** Streamable HTTP server (`POST /mcp`) protected by an API key (`MCP_API_KEY`). This lets Claude send missions to Vireak Sok and his 9 specialists, chat directly with any specialist, and read mission results and Kanban board tasks without manual copy-paste.

---

## 1. Required Environment Secrets

Add these secrets in **AI Studio -> Settings -> Secrets** (never hardcode them in code or paste real keys into chat):

| Secret | Required | Value |
| --- | --- | --- |
| `MCP_API_KEY` | **Yes** | A strong random secret (at least 12 characters, recommended 32+ random characters). Example generator: `openssl rand -hex 24`. |
| `MCP_SERVER_URL` | Optional | Your HQ public MCP endpoint, e.g. `https://<your-app-host>/mcp`. If omitted, HQ automatically derives `${APP_URL}/mcp`. |

> **Fail-closed protection:** Until `MCP_API_KEY` is configured, `POST /mcp` refuses all requests with HTTP `503`. Every request must send `Authorization: Bearer <MCP_API_KEY>` or `X-API-Key: <MCP_API_KEY>`.

---

## 2. Exposed MCP Tools

| Tool | Purpose | Key Parameters |
| --- | --- | --- |
| `list_agents` | List all 10 HQ specialists (`manager`, `pm`, `designer`, `frontend`, `developer`, `qa`, `security`, `devops`, `researcher`, `writer`), their models, and live status. | *(none)* |
| `start_mission` | Dispatch a multi-agent engineering mission to Vireak Sok (`/api/missions`). Returns `missionId`, `status`, and `currentStage`. | `prompt` *(required)*, `priority` (`low` \| `medium` \| `high` \| `critical`), `language` (`en` \| `km`), `projectName`, `repoFullName`, `stack`, `projectRules` |
| `get_mission` | Read live progress, current delivery stage, 4-item Definition of Done checklist, specialist outputs, final report, PR proposal status, and CI summary. | `missionId` *(required)* |
| `list_missions` | List recent HQ missions with status, stage, DoD count, token usage, and estimated cost. | `limit` *(1–25, default 10)* |
| `chat_agent` | Chat directly with any of the 10 specialists (`/api/agents/:agentId/chat`) and receive their immediate reply. | `agentId` *(required)*, `message` *(required)*, `language` (`en` \| `km`), `projectName`, `stack`, `projectRules` |
| `list_board_tasks` | Read the HQ Kanban task board (`todo`, `in_progress`, `review`, `done`) including assigned agents, PR links, CI status, and DoD checklist. | `column` (`all` \| `todo` \| `in_progress` \| `review` \| `done`), `missionId` |

### Safety & Approval Rules
- Claude **cannot** merge GitHub pull requests, open PR commits without approval, delete data, or bypass Vireak's human approval gates via MCP.
- Every MCP mission or direct chat is logged in **Command -> Approvals Audit** and tracked in **Command -> Usage & Analytics**.

---

## 3. Connect from Claude Code (CLI)

```bash
claude mcp add --transport http xemxao-hq \
  "https://<YOUR_APP_URL>/mcp" \
  --header "Authorization: Bearer <YOUR_MCP_API_KEY>"
```

Verify the connection inside Claude Code:
```bash
claude mcp list
```

---

## 4. Connect from Claude Desktop (`claude_desktop_config.json`)

Add this entry to your Claude Desktop config file (`mcpServers`):

```json
{
  "mcpServers": {
    "xemxao-engineer-hq": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "https://<YOUR_APP_URL>/mcp",
        "--header",
        "Authorization: Bearer <YOUR_MCP_API_KEY>"
      ]
    }
  }
}
```

Restart Claude Desktop, and the 6 `xemxao-engineer-hq` tools will appear in Claude's tool picker.

---

## 5. Quick Verification with `curl`

1. **Initialize MCP session:**
```bash
curl -X POST "https://<YOUR_APP_URL>/mcp" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <YOUR_MCP_API_KEY>" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"curl","version":"1.0"}}}'
```

2. **List tools:**
```bash
curl -X POST "https://<YOUR_APP_URL>/mcp" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <YOUR_MCP_API_KEY>" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'
```

3. **Ask Marcus (Backend Developer) a question via MCP:**
```bash
curl -X POST "https://<YOUR_APP_URL>/mcp" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <YOUR_MCP_API_KEY>" \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"chat_agent","arguments":{"agentId":"developer","message":"List 3 best practices for idempotent webhook handlers."}}}'
```
