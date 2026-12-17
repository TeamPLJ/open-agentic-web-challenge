"""CORE-07. Combine two observations for a single local comparison."""

_CONTEXT_FIELDS = ("site", "job", "localItem", "localTemplate", "version")


def solve(inputs):
    if not isinstance(inputs, dict) or ("PLJ-46" in inputs) == ("46" in inputs):
        return {"code": "INVALID"}

    context = inputs.get("PLJ-46", inputs.get("46"))
    extra = inputs.get("extra")
    if not isinstance(context, dict) or not isinstance(extra, dict):
        return {"code": "INVALID"}
    if extra.get("storageDisabled", True) is not True:
        return {"code": "INVALID"}

    for key in _CONTEXT_FIELDS:
        value = context.get(key)
        if not isinstance(value, str) or not value.strip():
            return {"code": "INVALID"}
        if key in extra and extra[key] != value:
            return {"code": "INVALID"}

    lv, ada = extra.get("lvFace"), extra.get("adaFace")
    if lv not in ("PASS", "FAIL") or ada not in ("PASS", "FAIL"):
        return {"decision": "INVALID"}
    if lv != ada:
        return {"decision": "HOLD"}
    return {"decision": "MATCH" if lv == "PASS" else "NO_MATCH"}
