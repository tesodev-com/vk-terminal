# Security

Please do not open a public issue for a security problem. Use **Security → Report a vulnerability** on this repository instead. Only the latest release gets fixes.

## What to know

- Commands started from the interface run in your own shell, with your permissions, and are shown in the terminal.
- Answers typed into the password card go only to the waiting command. They are not written to disk, history or settings.
- MCP access is off by default. When on, it uses a local socket only your user can open, and asks before each command. Any program running as your user can send a request. "Direct access" runs without asking; it turns off when the app closes.
- Command history is kept in `~/.vk-terminal/history.jsonl` for 30 days. Commands that look like they contain a secret, and commands that start with a space, are left out. This is a guess and will not catch every secret.
- Sites opened in the built-in browser cannot call the app's commands.
- In an SSH tab the browser uses a SOCKS5 proxy on 127.0.0.1. While the connection is open, other programs on your computer can use it too.

The full list is in [README.tr.md](README.tr.md#güvenlik-kararları) (Turkish).
