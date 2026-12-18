"""가상 입력에 대한 계약 시험용 예시입니다.
이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다. 명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다. 세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다."""
from copy import deepcopy
def solve(x):
    public=('service','postId','version','alias','displayName','bio','duration')
    x=dict(x,rows=[{k:r[k] for k in public if k in r} for r in x['rows']])

    if 'alias' not in x and x['service'] not in ('PROFILE','PHOTO'):return {'code':'UNSUPPORTED'}
    if 'alias' in x:
        posts=[r for r in x['rows'] if r.get('alias')==x['alias'] and r['service'] in ('PROFILE','PHOTO')]
        return dict(site='SOCIAL',code='MATCH',posts=posts) if posts else {'code':'EMPTY'}
    rows=[r for r in x['rows'] if r['service']==x['service'] and r['postId']==x['postId']]
    if not rows:return {'code':'EMPTY'}
    return dict(site='SOCIAL',code='MATCH',**rows[0])
