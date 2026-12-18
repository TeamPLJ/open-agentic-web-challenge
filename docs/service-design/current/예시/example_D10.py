"""가상 입력에 대한 계약 시험용 예시입니다.
이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다. 명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다. 세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다."""
from copy import deepcopy
def solve(x):
    if not x.get('person') or not x.get('facts','').strip() or not x.get('evidenceVersion') or x.get('withdrawn'):return {'state':'HOLD'}

    case,site,service,number=x['key']
    if service not in {'SOCIAL':['PROFILE','PHOTO'],'VIDEO':['VIDEO']}.get(site,[]):return {'state':'HOLD'}
    if x.get('previewRef')!='/preview/'+service+'/'+number+'/'+str(x['version']):return {'state':'HOLD'}
    if not x.get('qualified') is True or x['version']!=x.get('basisVersion') or x['type'] not in x['reasons'] or x['candidate']!=x.get('basisFor'):return {'state':'HOLD'}
    return dict(zip(['caseId','site','service','postId'],x['key']),type=x['type'],version=x['version'],qualified=True,person=x['person'],purpose='REPORT',facts=x['facts'],evidenceVersion=x['evidenceVersion'])
