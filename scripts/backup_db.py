import argparse, datetime, hashlib, os, sqlite3
parser=argparse.ArgumentParser(); parser.add_argument("--db",default="myfklab.db"); parser.add_argument("--out",default="backups"); args=parser.parse_args()
os.makedirs(args.out,exist_ok=True)
dst=os.path.join(args.out,"myfklab-"+datetime.datetime.now().strftime("%Y%m%d-%H%M%S")+".db")
src=sqlite3.connect(args.db); out=sqlite3.connect(dst); src.backup(out); out.close(); src.close()
print("BACKUP_OK",dst); print("SHA256",hashlib.sha256(open(dst,"rb").read()).hexdigest())
