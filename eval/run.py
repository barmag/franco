import json,re,sys,time,urllib.request
S,port,tag,kw=sys.argv[1],sys.argv[2],sys.argv[3],json.loads(sys.argv[4])
SYS='''You convert Egyptian Arabizi (Franco) into Arabic script, as an Egyptian would type it in a chat.
Rules:
- Write Egyptian dialect exactly as said. Never change it to formal Arabic, never translate, never answer the message.
- Keep real English words, names of products and full English phrases in Latin letters. Text already in Arabic script stays as is.
- Keep the punctuation, numbers and word order.
- Output only the converted text.'''
SHOT=[("2a3deen fel balcona, te7eb teegy?","قاعدين في البلكونة، تحب تيجي؟"),("ab3atlak el file 3ala Slack kaman shwaya","ابعتلك ال file على Slack كمان شوية"),("See you there, matet2a5arsh","See you there, ماتتأخرش")]
NS=kw.pop('shots',3) if isinstance(kw,dict) else 3
SHOT=(json.load(open(S+'/shots.json'))+[list(x) for x in SHOT])[-NS:] if NS else []
def norm(t):
    t=t.replace('<|END_OF_TURN_TOKEN|>','')
    t=t.lower();t=re.sub('[\u064b-\u0652\u0640\u200e\u200f]','',t)
    t=re.sub('[أإآٱ]','ا',t).replace('ى','ي').replace('ة','ه').replace('’',"'")
    t=re.sub(r"[^\w\s']",' ',t);t=re.sub(r'(^|\s)(ال|لل|بت|و)\s+(?=[a-z0-9]|\S)',lambda m:m[1]+m[2],t)
    return t.split()
def ed(a,b):
    d=list(range(len(b)+1))
    for i,x in enumerate(a,1):
        p,d[0]=d[0],i
        for j,y in enumerate(b,1):p,d[j]=d[j],min(d[j]+1,d[j-1]+1,p+(x!=y))
    return d[-1]
def ask(t):
    m=[{"role":"system","content":SYS}]
    for a,b in SHOT:m+=[{"role":"user","content":a},{"role":"assistant","content":b}]
    m.append({"role":"user","content":t})
    if 'prefill' in kw:
        post=lambda u,b:json.load(urllib.request.urlopen(urllib.request.Request(f'http://127.0.0.1:{port}{u}',json.dumps(b).encode(),{'Content-Type':'application/json'}),timeout=180))
        t0=time.time();pr=post('/apply-template',{"messages":m,"chat_template_kwargs":kw.get('kwargs',{})})['prompt']
        pr=pr.removesuffix(kw.get('strip','')) if kw.get('strip') else pr
        j=post('/completion',{"prompt":pr+kw['prefill'],"temperature":0,"n_predict":200,"stop":kw['stop']});return j['content'],time.time()-t0,j['tokens_predicted']
    r=urllib.request.Request(f'http://127.0.0.1:{port}/v1/chat/completions',json.dumps({"messages":m,"temperature":0,"max_tokens":400,"chat_template_kwargs":kw}).encode(),{'Content-Type':'application/json'})
    t0=time.time();j=json.load(urllib.request.urlopen(r,timeout=180));return j['choices'][0]['message'].get('content') or '',time.time()-t0,j['usage']['completion_tokens']
ask("ahlan");E=W=X=0;T=[];out=[]
for q,ref in json.load(open(S+'/'+(sys.argv[5] if len(sys.argv)>5 else 'set.json'))):
    o,dt,n=ask(q);o=o.strip();h=norm(o);e,L=min((ed(norm(r),h),len(norm(r))) for r in ref.split('|'))
    E+=e;W+=L;X+=e==0;T.append(dt);out.append([q,o,e,round(dt,2)]);print(flush=True,end="");print(f"{'OK ' if e==0 else 'x'+str(e)+' '} {dt:4.1f}s {n:4d}t | {q}\n        {o}")
T.sort();print(f"== {tag}: sentences exact {X}/{len(out)}, words right {100*(1-E/W):.1f}% ({W-E}/{W}), median {T[len(T)//2]:.2f}s max {T[-1]:.2f}s")
json.dump(out,open(f'{S}/out-{tag}-{len(out)}.json','w'),ensure_ascii=False)
