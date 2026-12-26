# Sort itemname-e.tsv by 'id' (in place)
python sort_tsv.py itemname-e.tsv -c id

# Sort skillgrp by 'skill_id' and write to a new file
python sort_tsv.py skillgrp.tsv -c skill_id -o skillgrp_sorted.tsv

# Sort skillname-e.tsv by 'id'
python sort_tsv.py skillname-e.tsv -c id -o skillname-e_sorted.tsv

# Force string sorting (e.g. for alphanumeric IDs)
python sort_tsv.py somefile.tsv -c id --string