"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    rows=x['networks']
    if any(not all(isinstance(r.get(k),str) and r[k].strip() for k in ('name','front_man','hocon')) for r in rows):return {'state':'INVALID'}
    if not x['https'] or not x['cors'] or not rows or len({r.get('name') for r in rows})!=len(rows) or not all(all(r.get(k) for k in ['name','front_man','hocon']) for r in rows):return {'state':'INVALID'}
    return dict(networks=rows)
