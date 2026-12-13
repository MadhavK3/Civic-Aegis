import pytest

from app.protocols.stream_source import SERIAL, stream_selector


@pytest.fixture(autouse=True)
def isolated_stream_selection(tmp_path, monkeypatch):
    """Tests start on the serial stream and never touch the operator's saved choice."""
    monkeypatch.setattr(stream_selector, "path", tmp_path / "stream_source.json")
    stream_selector.select(SERIAL)
    yield stream_selector
    stream_selector.reload()
