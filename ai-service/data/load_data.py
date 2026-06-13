import csv
import logging
import os

from config import DATASET_DIR

logger = logging.getLogger(__name__)
_product_catalog: dict[int, dict] = {}


def load_product_catalog() -> dict[int, dict]:
    global _product_catalog
    if _product_catalog:
        return _product_catalog
    path = os.path.join(DATASET_DIR, "product_catalog.csv")
    if not os.path.exists(path):
        logger.warning(f"product_catalog.csv not found at {path}")
        return {}
    with open(path, encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        for row in reader:
            pid = int(row["product_id"])
            _product_catalog[pid] = row
    logger.info(f"Loaded {len(_product_catalog)} products from catalog")
    return _product_catalog


def load_user_history(user_id: int) -> list[int]:
    """Return list of product_ids the user interacted with (view/click/purchase)."""
    path = os.path.join(DATASET_DIR, "user_behavior.csv")
    if not os.path.exists(path):
        return []
    history: list[int] = []
    relevant = {"view", "click", "add_to_cart", "purchase"}
    with open(path, encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        for row in reader:
            if (
                int(row["user_id"]) == user_id
                and row["action"] in relevant
                and row.get("product_id")
            ):
                history.append(int(row["product_id"]))
    return history
