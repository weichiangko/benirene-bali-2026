import pyarrow.fs as pf, pyarrow.dataset as ds, pyarrow.compute as pc, pyarrow.parquet as pq, sys, time
s=pf.S3FileSystem(anonymous=True,region='us-west-2')
W,S,E,N=114.40,-8.98,115.75,-8.03
F={'segment':('transportation',['id','geometry','bbox','subtype','class','names','road_flags']),
'water':('base',['id','geometry','bbox','subtype','class','names']),
'land':('base',['id','geometry','bbox','subtype','class','names']),
'land_use':('base',['id','geometry','bbox','subtype','class','names']),
'place':('places',['id','geometry','bbox','names','categories','confidence','basic_category','operating_status']),
'division':('divisions',['id','geometry','bbox','subtype','class','names','population'])}
for t in sys.argv[1:]:
  th,cols=F[t];t0=time.time()
  d=ds.dataset(f'overturemaps-us-west-2/release/2026-12-16.0/theme={th}/type={t}',filesystem=s,format='parquet')
  have=[c for c in cols if c in d.schema.names]
  b=lambda k:pc.field('bbox',k)
  tb=d.to_table(columns=have,filter=(b('xmin')<E)&(b('xmax')>W)&(b('ymin')<N)&(b('ymax')>S))
  pq.write_table(tb,t+'.parquet');print(t,tb.num_rows,tb.nbytes,round(time.time()-t0),have,flush=True)
