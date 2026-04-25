# tgrep Extension

Fast trigram-indexed grep for large codebases - up to **65x faster** than ripgrep on large repos.

## Features

### Tools (callable by LLM)

| Tool | Description |
|------|-------------|
| `tgrep_search` | Fast regex search using trigram index |
| `tgrep_index` | Build/update trigram index |
| `tgrep_serve` | Start search server (background) |
| `tgrep_status` | Check index/server status |
| `tgrep_count` | Count text files |

### Commands (user-invokable)

| Command | Description |
|---------|-------------|
| `/tgrep-search <pattern>` | Search with tgrep |
| `/tgrep-index` | Build trigram index |
| `/tgrep-serve` | Start tgrep server |
| `/tgrep-status` | Show server status |
| `/tgrep-count` | Count text files |

## Installation

First, install tgrep from Microsoft:

```bash
# From source
git clone https://github.com/microsoft/tgrep
cd tgrep
cargo install --path tgrep-cli

# Or use the install scripts
./scripts/install.sh   # Linux/macOS
./scripts/install.ps1  # Windows
```

## Usage

### Quick Start

```bash
# 1. Index your codebase (do once)
tgrep index .

# 2. Start server (optional, for persistent fast searches)
tgrep serve .

# 3. Search - instant results!
tgrep "TODO|FIXME" .
tgrep "function" . -t rust
tgrep "error" . -i -C 3
```

### Example Searches

```bash
# Basic search
tgrep "fn main" .

# Case-insensitive
tgrep "error" . -i

# Multiple patterns (OR)
tgrep -e "TODO" -e "FIXME" .

# File type filter
tgrep "class" . -t rust

# With context
tgrep "validate" . -C 3

# Glob filter
tgrep "TODO" . -g "*.ts"
```

## Performance

tgrep pre-builds a trigram index so searches only touch files that could match:

| Repo | ripgrep | tgrep | Speedup |
|------|---------|-------|---------|
| chromium (494K files) | 71s | 3s | 23x |
| gecko-dev (388K files) | 39s | 0.6s | 65x |
| kubernetes (29K files) | 1s | 0.14s | 7x |

## Auto-Discovery

Place this extension in your project:
```
your-project/
├── .pi/extensions/tgrep/
│   ├── index.ts
│   └── package.json
```

Or globally:
```
~/.pi/agent/extensions/tgrep/
```

## Notes

- The index is automatically built in the background when you start a server
- The server watches for file changes and keeps the index updated
- You can search immediately even while the index is being built
- Output is truncated to 2000 lines / 50KB to save tokens