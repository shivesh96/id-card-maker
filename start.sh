#!/usr/bin/env bash

set -e

echo "================================"
echo "       PROJECT STARTUP"
echo "================================"

OS="$(uname -s)"

install_node() {
    case "$OS" in
        Darwin)
            if ! command -v brew >/dev/null 2>&1; then
                echo "Installing Homebrew..."
                /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
                eval "$(/opt/homebrew/bin/brew shellenv)" 2>/dev/null || true
                eval "$(/usr/local/bin/brew shellenv)" 2>/dev/null || true
            fi
            brew install node
            ;;
        Linux)
            if command -v apt-get >/dev/null 2>&1; then
                sudo apt-get update
                sudo apt-get install -y nodejs npm
            elif command -v dnf >/dev/null 2>&1; then
                sudo dnf install -y nodejs npm
            elif command -v pacman >/dev/null 2>&1; then
                sudo pacman -Sy --noconfirm nodejs npm
            elif command -v zypper >/dev/null 2>&1; then
                sudo zypper install -y nodejs npm
            else
                echo "Unsupported Linux package manager."
                exit 1
            fi
            ;;
        *)
            echo "Unsupported operating system: $OS"
            exit 1
            ;;
    esac
}

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
    echo "Node.js/npm not found. Installing..."
    install_node
fi

echo ""
echo "Node.js: $(node --version)"
echo "NPM: $(npm --version)"

if [ ! -d "node_modules" ]; then
    echo "Installing project dependencies..."
    npm install
fi

echo ""
echo "Starting application (zero npm dependencies required)..."
npm start


# xattr -d com.apple.quarantine start.sh
# chmod +x start.sh
# ./start.sh
# PORT=3097 bash ./start.sh

