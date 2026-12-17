"""PLJ-20. Convert synthetic server comparison results without storing inputs."""

# Each job binds one server item to a specific platform location.
_JOBS = {
    "J2": ("META", "FACEBOOK", "17", "LF17", "DEMO_DUAL", "V1"),
    "J3": ("META", "INSTAGRAM", "17", "LI17", "DEMO_DUAL", "V1"),
    "J1": ("YOUTUBE", "YOUTUBE", "51", "L51", "DEMO_DUAL", "V1"),
    "J6": ("REDDIT", "REDDIT", "62", "LR62", "DEMO_DUAL", "V1"),
}


def _part(inputs, number):
    long_key = "PLJ-" + number
    if (number in inputs) == (long_key in inputs):
        return None
    return inputs[number] if number in inputs else inputs[long_key]


def solve(inputs):
    """Accept a single JSON value and return only the permitted public fields."""
    invalid = {"site": "YOUTUBE", "code": "INVALID"}
    if not isinstance(inputs, dict):
        return invalid
    task = _part(inputs, "46")
    permit = _part(inputs, "43")
    extra = inputs.get("extra")
    if not isinstance(task, dict):
        return invalid
    if task.get("site") in ("META", "REDDIT"):
        invalid["site"] = task["site"]

    job = task.get("job")
    if not isinstance(job, str) or job not in _JOBS:
        return invalid
    site, service, post_id, item, template, version = _JOBS[job]
    if task != {
        "site": site, "job": job, "localItem": item,
        "localTemplate": template, "version": version,
    }:
        return invalid

    if (not isinstance(permit, dict)
            or permit.get("mockAllowed") is not True
            or not isinstance(permit.get("fixture"), str)
            or type(permit.get("realAllowed")) is not bool
            or not isinstance(permit.get("release"), str)):
        return invalid
    if (not isinstance(extra, dict)
            or extra.get("job") != job
            or extra.get("currentVersion") != version
            or extra.get("grantValid") is not True
            or extra.get("storageDisabled", True) is not True
            or type(extra.get("selectedOnSite")) is not bool):
        return invalid

    count = extra.get("count", 2)
    if type(count) is not int or count < 1:
        return invalid
    chosen = extra["selectedOnSite"]
    location = {"site": site, "service": service, "postId": post_id}
    if chosen and "selected" in extra and extra["selected"] != location:
        return invalid

    result = extra.get("result")
    if not isinstance(result, dict) or result.keys() != {"lvFace", "adaFace"}:
        return invalid
    lv, ada = result["lvFace"], result["adaFace"]
    if lv not in ("PASS", "FAIL") or ada not in ("PASS", "FAIL"):
        return invalid
    if lv != ada:
        return {"site": site, "review": "HOLD"}
    if lv == "FAIL":
        return {"site": site, "code": "NO_MATCH"}
    if not chosen:
        return {"site": site, "code": "MATCH", "count": count}
    return {**location, "via": "PLATFORM_CHOICE", "code": "MATCH"}
