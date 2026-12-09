from copy import deepcopy
from dataclasses import dataclass
from datetime import datetime
from importlib.resources import files
import os
from typing import TYPE_CHECKING

import psycopg
from psycopg import sql
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from ..agent.ports import NoticeInput
from ..services.common import as_kst, stamp
from ..services.notices import Notice

if TYPE_CHECKING:
    from ..services.demo import DemoState


@dataclass(frozen=True)
class Table:
    name: str
    keys: tuple[str, ...] = ("id",)
    documents: tuple[str, ...] = ("data",)


TABLES = (
    Table("demo_session", documents=("metadata",)), Table("households"), Table("notices"),
    Table("inquiries"), Table("notifications"), Table("chats"), Table("proposals"),
    Table("proposal_steps", ("proposal_id", "device_id", "command"), ("result",)),
)


def index_rows(rows: list[dict], keys: tuple[str, ...]) -> dict:
    return {tuple(row[key] for key in keys): row for row in rows}


def _notice_row(notice: Notice, position: int) -> dict:
    return {
        "id": notice.id, "position": position, "revision": notice.revision,
        "published_at": as_kst(notice.publication["publishedAt"]) if notice.publication else None,
        "original_file": notice.source.content,
        "data": {
            "source": {"source": notice.source.source, "text": notice.source.text,
                       "filename": notice.source.filename, "media_type": notice.source.media_type},
            "original": notice.original, "draft": notice.draft, "fixture_id": notice.fixture_id,
            "live": notice.live, "publication": notice.publication, "judgments": notice.judgments,
            "offers": sorted(notice.offers),
        },
    }


def _proposal_rows(proposal: dict) -> tuple[dict, list[dict]]:
    data = {key: value for key, value in proposal.items() if key not in {"steps", "stepResults"}}
    if data["_execute_at"]:
        data["_execute_at"] = stamp(data["_execute_at"])
    if data["_outage"]:
        notice, index, off_at, on_at = data["_outage"]
        data["_outage"] = [notice, index, stamp(off_at), stamp(on_at)]
    row = {"id": proposal["id"], "household_id": proposal["household"], "notice_id": proposal["noticeId"],
           "state": proposal["state"], "expires_at": as_kst(proposal["expiresAt"]), "data": data}
    steps = []
    results = {(item["device"], item["command"]): item for item in proposal["stepResults"]}
    for position, step in enumerate(proposal["steps"]):
        result = results.get((step["device"], step["command"]))
        running = data.get("_running")
        if result:
            phase = "finished"
        elif running and (running["device"], running["command"]) == (step["device"], step["command"]):
            phase = "running"
        elif proposal["state"] in {"실행 안 함", "차단 실패", "다시 켜기 실패", "처리 완료"}:
            phase = "canceled"
        else:
            phase = "pending"
        run_at = as_kst(step["at"]) if "at" in step else proposal["_execute_at"]
        steps.append({"proposal_id": proposal["id"], "device_id": step["device"], "command": step["command"],
                      "position": position, "run_at": run_at, "phase": phase, "result": result})
    return row, steps


def snapshot(state: "DemoState") -> dict:
    session = {
        "id": 1, "clock_at": state._base_clock, "wall_at": state._base_wall,
        "metadata": {
            "ids": state._ids, "next_notice_number": state.notices.next_notice_number,
            "actions": sorted(state.notices.actions),
            "exposures": [[*key, interest, stamp(at)] for key, (interest, at) in state.notices.exposures.items()],
            "place_history": sorted(state.notices.place_history),
            "briefings": [[*key, value] for key, value in state.notices._briefings.items()],
            "outage_checks": sorted(state.devices.outage_checks), "arrival_checked": sorted(state.devices.arrival_checked),
            "absence_checked": sorted(state.devices.absence_checked), "trips": state.devices.trips,
            "away_readings": [[*key, *value] for key, value in state.devices.away_readings.items()],
            "last_polled": {key: stamp(value) for key, value in state.devices.last_polled.items()},
            "event_receipts": state.event_receipts,
        },
    }
    proposals, steps = [], []
    for proposal in state.devices.proposals.values():
        row, entries = _proposal_rows(proposal)
        proposals.append(row)
        steps.extend(entries)
    groups = {
        "demo_session": [session],
        "households": [{"id": item["id"], "data": item} for item in state.households.values()],
        "notices": [_notice_row(item, index) for index, item in enumerate(state.notices.records.values())],
        "inquiries": [
            {"id": item["id"], "notice_id": state.inquiry_contexts.get(item["id"]), "state": item["state"],
             "data": {"inquiry": item, "questions": state.inquiry_questions.get(item["id"], [item["question"]])}}
            for item in state.inquiries.values()
        ],
        "notifications": [
            {"id": item["id"], "household_id": item["household"], "sent_at": as_kst(item["at"]), "data": item}
            for item in state.notifications
        ],
        "chats": [
            {"id": item["id"], "household_id": item["household"], "notice_id": item["noticeId"],
             "inquiry_id": item["inquiryId"], "sent_at": as_kst(item["at"]), "data": item} for item in state.chats
        ],
        "proposals": proposals,
        "proposal_steps": steps,
    }
    return {table.name: index_rows(groups[table.name], table.keys) for table in TABLES}


def restore(state: "DemoState", data: dict, *, restore_clock: bool) -> None:
    def rows(table: str):
        return data[table].values()

    session = next(iter(rows("demo_session")))
    metadata = session["metadata"]
    if restore_clock:
        state.restore_clock(as_kst(session["clock_at"]), as_kst(session["wall_at"]))
    state._ids = metadata["ids"]
    state.households = {row["id"]: row["data"] for row in rows("households")}
    state.notices.records = {}
    for row in sorted(rows("notices"), key=lambda item: item["position"]):
        fields = row["data"]
        source = NoticeInput(**fields["source"], content=row["original_file"])
        notice = Notice(row["id"], source, fields["original"], fields["draft"], fields["fixture_id"], row["revision"],
                        fields["live"], fields["publication"], fields["judgments"], set(fields["offers"]))
        state.notices.records[notice.id] = notice
    state.notices.next_notice_number = metadata["next_notice_number"]
    state.notices.actions = {tuple(item) for item in metadata["actions"]}
    state.notices.exposures = {(hh, notice): (interest, as_kst(at)) for hh, notice, interest, at in metadata["exposures"]}
    state.notices.place_history = {tuple(item) for item in metadata["place_history"]}
    state.notices._briefings = {(hh, day): briefing for hh, day, briefing in metadata["briefings"]}
    def ordered(table: str):
        return sorted(rows(table), key=lambda row: int(row["id"].split("-")[1]))

    state.notifications = [row["data"] for row in ordered("notifications")]
    for item in state.notifications:
        if item["kind"] == "장소" and "place" not in item:
            sources = set(item.get("sourceIds") or [item["sourceId"]])
            places = {
                place for hh, place, source, day in state.notices.place_history
                if hh == item["household"] and source in sources and day == item["at"][:10]
            }
            item["place"] = next(iter(places)) if len(places) == 1 else None
    state.chats = [row["data"] for row in ordered("chats")]
    state.inquiries = {row["id"]: row["data"]["inquiry"] for row in ordered("inquiries")}
    first_questions = {}
    for chat in state.chats:
        created_at = chat.setdefault("createdAt", chat["at"])
        inquiry_id = chat["inquiryId"]
        if inquiry_id is not None:
            first_questions[inquiry_id] = min(first_questions.get(inquiry_id, created_at), created_at, key=as_kst)
    for inquiry_id, inquiry in state.inquiries.items():
        inquiry.setdefault("createdAt", first_questions.get(inquiry_id))
    state.inquiry_contexts = {row["id"]: row["notice_id"] for row in rows("inquiries")}
    state.inquiry_questions = {row["id"]: row["data"]["questions"] for row in rows("inquiries")}
    state.devices.outage_checks = {tuple(item) for item in metadata["outage_checks"]}
    state.devices.arrival_checked = {tuple(item) for item in metadata["arrival_checked"]}
    state.devices.absence_checked = {tuple(item) for item in metadata["absence_checked"]}
    state.devices.trips = metadata["trips"]
    state.devices.away_readings = {(hh, device): (switch, power) for hh, device, switch, power in metadata["away_readings"]}
    state.devices.last_polled = {key: as_kst(value) for key, value in metadata.get("last_polled", {}).items()}
    state.event_receipts = metadata.get("event_receipts", {})
    state.devices.proposals = {}
    for row in ordered("proposals"):
        proposal = row["data"]
        proposal["_execute_at"] = as_kst(proposal["_execute_at"]) if proposal["_execute_at"] else None
        if proposal["_outage"]:
            notice, index, off_at, on_at = proposal["_outage"]
            proposal["_outage"] = (notice, index, as_kst(off_at), as_kst(on_at))
        proposal.update(steps=[], stepResults=[])
        state.devices.proposals[row["id"]] = proposal
    for row in sorted(rows("proposal_steps"), key=lambda item: item["position"]):
        proposal = state.devices.proposals[row["proposal_id"]]
        step = {"device": row["device_id"], "command": row["command"]}
        if proposal["_outage"] and row["run_at"]:
            step["at"] = stamp(row["run_at"])
        proposal["steps"].append(step)
        if row["result"]:
            proposal["stepResults"].append(row["result"])


class PostgresStore:
    def __init__(self, dsn: str):
        self.dsn = dsn
        self.connection = None
        self.saved: dict | None = None

    @classmethod
    def from_environment(cls):
        dsn = os.getenv("DATABASE_URL", "").strip()
        if dsn or os.getenv("PGHOST"):
            return cls(dsn)
        return None

    def open(self, state: "DemoState") -> None:
        connection = psycopg.connect(self.dsn, connect_timeout=5, row_factory=dict_row)
        self.connection = connection
        try:
            with connection.transaction():
                if not connection.execute("SELECT pg_try_advisory_lock(864190137) AS acquired").fetchone()["acquired"]:
                    raise RuntimeError("Home OS already has an active backend on this database.")
                connection.execute(files(__package__).joinpath("schema.sql").read_text(encoding="utf-8"))
                current = {
                    table.name: index_rows(connection.execute(
                        sql.SQL("SELECT * FROM {}").format(sql.Identifier(table.name))
                    ).fetchall(), table.keys)
                    for table in TABLES
                }
            self.saved = deepcopy(current)
            if current["demo_session"]:
                restore(state, current, restore_clock=True)
            else:
                self.save(state)
        except BaseException:
            self.close()
            raise

    def close(self) -> None:
        if self.connection is not None:
            self.connection.close()
            self.connection = None

    def check(self) -> None:
        with self.connection.transaction():
            self.connection.execute("SELECT 1")

    def rollback(self, state: "DemoState") -> None:
        if self.saved is not None and self.saved["demo_session"]:
            restore(state, deepcopy(self.saved), restore_clock=True)

    def save(self, state: "DemoState") -> None:
        next_snapshot = snapshot(state)
        if next_snapshot == self.saved:
            return
        with self.connection.transaction():
            with self.connection.cursor() as cursor:
                for table in reversed(TABLES):
                    previous = self.saved[table.name]
                    removed = previous.keys() - next_snapshot[table.name].keys()
                    if removed:
                        where = sql.SQL(" AND ").join(
                            sql.SQL("{} = %s").format(sql.Identifier(column)) for column in table.keys
                        )
                        cursor.executemany(sql.SQL("DELETE FROM {} WHERE ").format(sql.Identifier(table.name)) + where, removed)
                for table in TABLES:
                    previous = self.saved[table.name]
                    changed = [row for key, row in next_snapshot[table.name].items() if previous.get(key) != row]
                    if changed:
                        self._upsert(cursor, table, changed)
        self.saved = deepcopy(next_snapshot)

    @staticmethod
    def _upsert(cursor, table: Table, rows: list[dict]) -> None:
        columns = tuple(rows[0])
        names = sql.SQL(", ").join(map(sql.Identifier, columns))
        keys = sql.SQL(", ").join(map(sql.Identifier, table.keys))
        updates = sql.SQL(", ").join(
            sql.SQL("{0} = EXCLUDED.{0}").format(sql.Identifier(column)) for column in columns if column not in table.keys
        )
        query = sql.SQL("INSERT INTO {} ({}) VALUES ({}) ON CONFLICT ({}) DO UPDATE SET {}").format(
            sql.Identifier(table.name), names, sql.SQL(", ").join(sql.Placeholder() for _ in columns), keys, updates,
        )
        cursor.executemany(query, [
            tuple(Jsonb(row[column]) if column in table.documents and row[column] is not None else row[column] for column in columns)
            for row in rows
        ])
