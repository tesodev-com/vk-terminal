# VK Terminal

A terminal with a desktop next to it. Every tab is a real shell; beside it, a desktop shows the same folder. Click something and the command it runs appears in the terminal. Type a command and the desktop follows.

[Website](https://tesodev-com.github.io/vk-terminal/) · [Download](https://github.com/tesodev-com/vk-terminal/releases/latest) · [Türkçe](README.tr.md)

![Files on the left, the terminal in the same folder on the right](docs/img/files.png)

macOS 14+ and Linux. Built with Tauri 2, Svelte 5 and xterm.js. The interface is available in English, Turkish, Chinese, Spanish and German.

## What it does

- **Files.** Browse, move, rename, change permissions, drag files in and out of the window.
- **Remote machines.** Open an SSH tab and the same screens work on the server. Drag files between your computer and a server, or between two servers.
- **Editor, Git, browser.** Edit files, stage and commit, and open sites. In an SSH tab the browser goes out through the server, so its `localhost` works too.
- **Commands as forms.** Fill in a form, see the command it builds, ask what each part means, then run it.
- **System.** Processes, services and logs, disks, live network traffic, users, scheduled jobs, SSH keys.
- **Archives.** Look inside zip, tar, 7z and rar files, extract all or part, compress with a password.
- **Prompts you can't miss.** When a command waits for a password or a yes/no, a card asks for it.
- **AI access, if you want it.** An MCP server lets tools such as Claude Code propose commands. It is off by default and asks before each one.

| | |
| --- | --- |
| ![Git changes and history](docs/img/git.png) | ![SSH keys and saved servers](docs/img/ssh.png) |
| ![Commands as forms](docs/img/commands.png) | ![The editor in the dark theme](docs/img/editor.png) |

## Install

Get the package for your system from the [latest release](https://github.com/tesodev-com/vk-terminal/releases/latest).

**macOS.** Open the `.dmg` and drag the app to Applications. It runs on Apple and Intel chips. The app is not notarized by Apple, so macOS blocks it the first time: go to System Settings → Privacy & Security and choose **Open Anyway**.

**Debian, Ubuntu**

```bash
sudo apt install ./vk-terminal-linux-x64.deb
```

**Fedora**

```bash
sudo dnf install ./vk-terminal-linux-x64.rpm
```

**Other distributions.** Make the `.AppImage` executable and run it. Use the `arm64` files on ARM machines.

This is an early release. Linux has been tried on X11 with Debian; reports from Wayland, KDE and GNOME are welcome.

## Build from source

You need Node 22+, pnpm, Rust and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).

```bash
pnpm install
pnpm app       # development
pnpm bundle    # packages
```

## Contributing

Issues and pull requests are welcome in English or Turkish. [CONTRIBUTING.md](CONTRIBUTING.md) explains where things are. To report a security problem, see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © 2026 Tesodev
