"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    import re
    if not x['confirmed'] or not re.fullmatch(r'[A-Za-z0-9_.]{1,40}',x['edited']):return {'state':'REVIEW','released':True}
    return dict(clue='ACCOUNT',alias=x['edited'],released=True)
