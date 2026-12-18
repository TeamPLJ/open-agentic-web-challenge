"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    if not x['allowed'] or not x['synthetic']:return dict(state='HOLD',rows=[],**({'previewRef':None} if 'preview' in x else {}))
    if 'attachment' in x:
        media=x['attachment']
        if x.get('role')!='AUTHOR' or not isinstance(media,dict) or set(media)!={'service','postId','version','fixture'} or media.get('fixture') not in x.get('allowedFixtures',[]) or not isinstance(media.get('postId'),str) or not media['postId'].isascii() or not media['postId'].isdigit() or media.get('version')!=1 or media.get('service') not in {'SOCIAL':['PHOTO','PROFILE'],'VIDEO':['VIDEO']}.get(x.get('site'),[]):return dict(state='HOLD',rows=[])
        if any((r['service'],r['postId'])==(media['service'],media['postId']) for r in x['rows']):return dict(state='HOLD',rows=[])
        return dict(rows=x['rows']+[{k:media[k] for k in ('service','postId','version')}])
    if 'preview' in x:
        key=x['preview']
        hits=[r for r in x['rows'] if all(r.get(k)==key.get(k) for k in ('service','postId','version'))]
        if len(hits)!=1 or key.get('service') not in ('PROFILE','PHOTO','VIDEO'):return dict(rows=[],previewRef=None)
        return dict(rows=hits,previewRef='/preview/'+key['service']+'/'+key['postId']+'/'+str(key['version']))
    return {'rows':x['rows']}
