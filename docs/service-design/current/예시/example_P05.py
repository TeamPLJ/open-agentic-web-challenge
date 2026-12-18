"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    if x['action'] not in ('lookup_profile','get_post_public'):return {'code':'UNSUPPORTED'}
    rows=[r for r in x['rows'] if r['service']=='VIDEO' and (r['postId']==x['postId'] if x['action']=='get_post_public' else r.get('alias')==x['alias'])]
    if not rows:return {'code':'EMPTY'}
    return dict(site='VIDEO',code='MATCH',posts=rows)
