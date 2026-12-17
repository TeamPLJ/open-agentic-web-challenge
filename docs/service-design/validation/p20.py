"""PLJ-20. Validate an internal synthetic job and project only its public status."""

# job -> (site, service, postId, localItem). All rows use DEMO_AURA and V1.
_JOBS = {
    "J1": ("YOUTUBE", "YOUTUBE", "51", "L51"),
    "J2": ("META", "FACEBOOK", "17", "LF17"),
    "J3": ("META", "INSTAGRAM", "17", "LI17"),
    "J6": ("REDDIT", "REDDIT", "62", "LR62"),
}
_REQUIRED = {"result", "selectedOnSite", "currentVersion", "grantValid", "job"}


def _valid_permission(permission):
    return (
        isinstance(permission, dict)
        and permission.keys() == {"fixture", "mockAllowed", "realAllowed", "release"}
        and isinstance(permission["fixture"], str)
        and permission["mockAllowed"] is True
        and type(permission["realAllowed"]) is bool
        and isinstance(permission["release"], str)
    )


def _valid_result(result):
    if not isinstance(result, dict) or result.keys() != {
        "faceDescriptor", "comparatorReady", "criteriaReady"
    }:
        return False
    face = result["faceDescriptor"]
    return (
        result["comparatorReady"] is False
        and result["criteriaReady"] is False
        and isinstance(face, dict)
        and face.keys() == {"status"}
        and face["status"] in ("ok", "no_face", "unmeasured")
    )


def _valid_extra(extra, task, location):
    if not isinstance(extra, dict) or not (
        _REQUIRED <= extra.keys() <= _REQUIRED | {"selected", "count"}
    ):
        return False
    count = extra.get("count", 2)
    return (
        extra["grantValid"] is True
        and extra["job"] == task["job"]
        and extra["currentVersion"] == task["version"]
        and type(extra["selectedOnSite"]) is bool
        and (not extra["selectedOnSite"] or extra.get("selected", location) == location)
        and type(count) is int
        and count > 0
        and _valid_result(extra["result"])
    )


def solve(inputs):
    """Return a fresh two-key dict for every JSON input."""
    fallback = {"site": "YOUTUBE", "code": "INVALID"}
    if not isinstance(inputs, dict):
        return fallback
    task_key = "PLJ-46" if "PLJ-46" in inputs else "46"
    permission_key = "PLJ-43" if "PLJ-43" in inputs else "43"
    if inputs.keys() != {task_key, permission_key, "extra"}:
        return fallback

    task = inputs[task_key]
    if not isinstance(task, dict) or not isinstance(task.get("job"), str):
        return fallback
    job = task["job"]
    if job not in _JOBS:
        return fallback
    site, service, post_id, item = _JOBS[job]
    if task != {
        "site": site, "job": job, "localItem": item,
        "localTemplate": "DEMO_AURA", "version": "V1",
    }:
        return fallback

    location = {"site": site, "service": service, "postId": post_id}
    if not _valid_permission(inputs[permission_key]) or not _valid_extra(
        inputs["extra"], task, location
    ):
        return {"site": site, "code": "INVALID"}
    return {"site": site, "review": "HOLD"}
