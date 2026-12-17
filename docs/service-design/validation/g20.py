"""PLJ-20. Convert a synthetic server job and its comparison to a public decision."""

# Synthetic server registry. A service is required to distinguish Meta posts.
_ROWS = (
    ("META", "FACEBOOK", "17", "J2", "LF17", "DEMO_3V", "V1"),
    ("META", "INSTAGRAM", "17", "J3", "LI17", "DEMO_3V", "V1"),
    ("YOUTUBE", "YOUTUBE", "51", "J1", "L51", "DEMO_3V", "V1"),
    ("REDDIT", "REDDIT", "62", "J6", "LR62", "DEMO_3V", "V1"),
)


def _ticket(inputs, number):
    full = "PLJ-" + number
    if (number in inputs) == (full in inputs):
        return None
    return inputs[number if number in inputs else full]


def _lookup(task):
    for site, service, post, job, item, template, version in _ROWS:
        if task == dict(site=site, job=job, localItem=item,
                        localTemplate=template, version=version):
            return dict(site=site, service=service, postId=post)
    return None


def solve(inputs):
    """Accept one JSON value and return a fresh, minimal response."""
    invalid = dict(site="YOUTUBE", code="INVALID")
    if type(inputs) is not dict:
        return invalid
    task = _ticket(inputs, "46")
    location = _lookup(task)
    if location is None:
        return invalid
    site = location["site"]
    invalid["site"] = site

    policy = _ticket(inputs, "43")
    extra = inputs.get("extra")
    if type(policy) is not dict or type(extra) is not dict:
        return invalid
    if (policy.get("mockAllowed") is not True
            or type(policy.get("realAllowed")) is not bool
            or type(policy.get("fixture")) is not str
            or type(policy.get("release")) is not str):
        return invalid
    if (extra.get("grantValid") is not True
            or extra.get("job") != task["job"]
            or extra.get("currentVersion") != task["version"]):
        return invalid

    selected = extra.get("selectedOnSite")
    count = extra.get("count", 2)
    if type(selected) is not bool or type(count) is not int or count < 1:
        return invalid
    if selected and extra.get("selected", location) != location:
        return invalid

    result = extra.get("result")
    if type(result) is not dict or result.keys() != {"status", "second"}:
        return invalid
    if type(result["second"]) is not bool:
        return invalid
    status = result["status"]
    if status == "hold":
        return dict(site=site, review="HOLD")
    if status == "out":
        return dict(site=site, code="NO_MATCH")
    if status != "keep":
        return invalid
    if not selected:
        return dict(site=site, code="MATCH", count=count)
    return dict(location, via="PLATFORM_CHOICE", code="MATCH")
