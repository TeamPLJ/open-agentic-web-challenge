"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    if 'alias' not in x and x['service'] not in ('PROFILE','PHOTO'):return {'code':'UNSUPPORTED'}
    if 'alias' in x:
        posts=[r for r in x['rows'] if r.get('alias')==x['alias'] and r['service'] in ('PROFILE','PHOTO')]
        return dict(site='SOCIAL',code='MATCH',posts=posts) if posts else {'code':'EMPTY'}
    rows=[r for r in x['rows'] if r['service']==x['service'] and r['postId']==x['postId']]
    if not rows:return {'code':'EMPTY'}
    return dict(site='SOCIAL',code='MATCH',**rows[0])
