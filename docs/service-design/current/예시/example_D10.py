"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    case,site,service,number=x['key']
    if service not in {'SOCIAL':['PROFILE','PHOTO'],'VIDEO':['VIDEO']}.get(site,[]):return {'state':'HOLD'}
    if x.get('previewRef')!='/preview/'+service+'/'+number+'/'+str(x['version']):return {'state':'HOLD'}
    if not x['confirmed'] or x['version']!=x['seen'] or x['type'] not in x['reasons'] or x['candidate']!=x['shown']:return {'state':'HOLD'}
    return dict(zip(['caseId','site','service','postId'],x['key']),type=x['type'],version=x['version'],confirmed=True)
