"""Read the synthetic Home OS demo fixtures packaged with the backend."""

import json
from importlib.resources import files
from typing import Any, Literal, get_args

DatasetName = Literal["seed", "notices", "agent", "rag", "scenarios"]


def load_dataset(name: DatasetName) -> dict[str, Any]:
    """Return a fresh copy of a fixture so scenarios can mutate it independently."""
    if name not in get_args(DatasetName):
        raise ValueError(f"Unknown mock dataset: {name}")

    resource = files(__package__).joinpath(f"{name}.json")
    return json.loads(resource.read_text(encoding="utf-8"))


def load_notice_attachment(notice_id: str) -> bytes:
    """Return the original upload bytes for a notice with an attachment."""
    for notice in load_dataset("notices")["notices"]:
        if notice["id"] == notice_id and notice["attachment"] is not None:
            filename = notice["attachment"]["filename"]
            return files(__package__).joinpath("attachments", filename).read_bytes()

    raise FileNotFoundError(f"No mock attachment for notice: {notice_id}")
