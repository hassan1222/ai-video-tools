import sys, pyarrow.parquet as pq, os
src, out = sys.argv[1], sys.argv[2]
t = pq.read_table(src)
print('columns:', t.column_names, 'rows:', t.num_rows)
rows = t.to_pylist()
os.makedirs(out, exist_ok=True)
for r in rows:
    a = r['audio']; name = os.path.basename(r['file']).rsplit('.', 1)[0] if r.get('file') else str(r['id'])
    open(f"{out}/{name}.flac", 'wb').write(a['bytes'])
    open(f"{out}/{name}.txt", 'w').write(r['text'].strip())
print('written', len(rows))
