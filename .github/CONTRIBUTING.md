# Contributing to Civic-Aegis

Thank you for contributing to Civic-Aegis.

## Development Setup

1. **Backend** (`backend/`):
   - Python 3.12+
   - Install dependencies: `pip install -r backend/requirements-dev.txt`
   - Run linter: `ruff check .`
   - Run tests: `python -m pytest`
2. **Frontend** (`frontend/`):
   - Node.js 24+
   - Install dependencies: `npm ci`
   - Run checks: `npm run lint`, `npm run typecheck`, `npm run coverage`, `npm run build`

## Pull Request Guidelines

- Create a feature branch from `main`.
- Keep changes focused and well-tested.
- Ensure CI checks pass before requesting review.
- Never commit `.env` files, API keys, or credentials.
