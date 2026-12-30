"""Entrypoint for the make.fun sandbox (predicted-crypto-week-02).

Copies PREDICTED.json from the entry tree (/bot/PREDICTED.json) to
/output/PREDICTED.json. Nothing else this program writes is scored.
Runs offline with the standard library only.
"""

import json
import shutil
from pathlib import Path

SOURCE = Path("/bot/PREDICTED.json")
TARGET = Path("/output/PREDICTED.json")
MAX_BYTES = 16_384  # the bounty caps PREDICTED.json at 16 KiB


def main() -> None:
    raw = SOURCE.read_bytes()
    if len(raw) > MAX_BYTES:
        raise SystemExit(f"PREDICTED.json is {len(raw)} bytes, over the 16 KiB cap")
    payload = json.loads(raw.decode("utf-8"))
    if not isinstance(payload, dict) or "handle" not in payload:
        raise SystemExit("PREDICTED.json is not a bind receipt: no handle")
    if "receipt" not in payload or "order" not in payload:
        raise SystemExit("PREDICTED.json is not a bind receipt: no order/receipt")
    if not str(payload["order"].get("client_order_id", "")).startswith("mf1:"):
        raise SystemExit("PREDICTED.json bind order carries no mf1: nonce")
    TARGET.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(SOURCE, TARGET)
    print(f"copied PREDICTED.json for @{payload['handle']} to {TARGET}")


if __name__ == "__main__":
    main()
