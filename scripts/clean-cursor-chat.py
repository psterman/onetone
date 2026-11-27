import argparse
import os
import sqlite3


def clean_state(path: str) -> None:
    if not os.path.exists(path):
        return
    con = sqlite3.connect(path)
    try:
        con.execute("BEGIN IMMEDIATE")
        tables = {r[0] for r in con.execute("select name from sqlite_master where type='table'")}
        if 'composerHeaders' in tables:
            con.execute('delete from composerHeaders')
        if 'cursorDiskKV' in tables:
            con.execute(
                "delete from cursorDiskKV where lower(key) like '%composer%' "
                "or lower(key) like '%conversation%' or lower(key) like '%aichat%'"
            )
        con.commit()
    finally:
        con.close()


def clear_search(path: str) -> None:
    if not os.path.exists(path):
        return
    con = sqlite3.connect(path)
    con.close()
    for suffix in ('', '-wal', '-shm'):
        candidate = path + suffix
        if os.path.exists(candidate):
            os.remove(candidate)


parser = argparse.ArgumentParser()
parser.add_argument('--state', required=True)
parser.add_argument('--search', required=True)
args = parser.parse_args()
clean_state(args.state)
clear_search(args.search)
print('Removed Composer/chat index data; preserved the Cursor state database and settings tables.')
