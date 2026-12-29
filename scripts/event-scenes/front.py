"""從遊戲檔取 NPC 正面站姿，存成 {輸出}/{npc id}.png。

由 build.mjs 呼叫，也可單獨跑：uv run --with pillow python front.py <pics.txt> <輸出>
pics.txt 每行「npc id 圖號」。站姿檔有五個方向，影格檔名尾碼 7 是正面（1 是側面，DB 收的那張）。
解圖沿用 ../tthol_data/scripts，遊戲檔位置也照那邊的 game_paths 設定。
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "..", "tthol_data", "scripts"))
sys.dont_write_bytecode = True

from decode_ewsp import iter_frames  # noqa: E402
from decode_npc_sprites import build_index  # noqa: E402
from game_paths import PAK_ROOT, UPDATE_ROOT  # noqa: E402

pics, out = sys.argv[1:3]
index = build_index(f"{PAK_ROOT}/shape")
for pic, actions in build_index(f"{UPDATE_ROOT}/SHAPE").items():
    index.setdefault(pic, {}).update(actions)
os.makedirs(out, exist_ok=True)
with open(pics, encoding="utf-8") as f:
    for line in f:
        npc, pic = line.split()
        frames = iter_frames(index[int(pic)]["wait"])
        front = next(im for name, im in frames if os.path.splitext(name)[0].endswith("7"))
        front.save(os.path.join(out, f"{npc}.png"))
