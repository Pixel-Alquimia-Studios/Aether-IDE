---
name: "Pytest Testing"
description: "Python testing with pytest: fixtures, parametrize, monkeypatch, markers and effective project layout"
---

# Pytest Testing

Idiomatic Python testing with pytest: less boilerplate, powerful fixtures.

## Layout

```
pyproject.toml          # [tool.pytest.ini_options] testpaths = ["tests"]
src/mypkg/…             # the code
tests/
  conftest.py           # shared fixtures
  test_pricing.py
  test_api/
```

Install: `pip install pytest` (+ `pytest-asyncio`, `pytest-cov` as needed). Name files `test_*.py`, functions `test_*`.

## Fixtures: the dependency injection of pytest

```python
import pytest
from mypkg.cart import Cart

@pytest.fixture
def cart():
    """Fresh cart per test — fixtures run once per test, not per session."""
    return Cart(currency="USD")

@pytest.fixture
def populated_cart(cart):
    cart.add("sku-1", qty=2)
    cart.add("sku-2", qty=1)
    return cart

def test_total(populated_cart):
    assert populated_cart.total() == 30
```

- Fixtures compose: a fixture can depend on other fixtures.
- Scope deliberately: `scope="session"` for expensive read-only setup (a Docker container, a compiled artifact); default `scope="function"` for everything mutable.
- Put shared fixtures in `conftest.py` — no imports needed, pytest discovers them.

## Parametrize: data-driven cases

```python
@pytest.mark.parametrize(
    ("date", "expected"),
    [("2024-01-01", 1), ("2024-12-31", 366), ("2023-02-28", 59)],
)
def test_day_of_year(date, expected):
    assert day_of_year(date) == expected
```

## Monkeypatch: the built-in spy

```python
def test_rate_lookup(monkeypatch):
    monkeypatch.setattr("mypkg.rates.fetch_rate", lambda code: 1.1)
    assert convert(10, "EUR") == 11

def test_env_config(monkeypatch):
    monkeypatch.setenv("API_TIMEOUT", "5")
```

Use `monkeypatch` for boundaries (env vars, module attributes). Prefer dependency injection when the design allows; reserve `unittest.mock.patch` for context-manager scoped patches.

## Async tests

```python
@pytest.mark.asyncio   # with pytest-asyncio
async def test_fetch_user():
    user = await get_user(1)
    assert user.name == "Ada"
```

## Useful markers

```ini
# pyproject.toml
[tool.pytest.ini_options]
markers = ["slow: marks tests as slow", "integration: hits real services"]
addopts = "-m 'not slow'"   # default: skip slow; CI runs -m '' for everything
```

Deselect with `pytest -m "not integration"`. Register custom markers or pytest warns.

## Coverage

```bash
pytest --cov=mypkg --cov-report=term-missing
```

Read the *missing lines*, not the percentage: uncovered error branches matter more than uncovered happy paths.

## Common pitfalls

- **Mutable default fixtures**: never share lists/dicts across tests via module-level state; use fixtures.
- **Testing implementation**: assert outputs and side effects at boundaries, not private calls.
- **Sleeping** (`time.sleep`) in tests: use `freezegun`/`time-machine` for time, or inject a clock.
- **Ignoring warnings**: run with `-W error` in CI at least once — deprecations become your bugs later.
