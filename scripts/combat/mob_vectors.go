//go:build ignore

// 怪打玩家的黃金測資：用 tthol-emulator 的 Go 實作（go/internal/combat 的 MobNormalChance、Physical、MobHit）
// 產生 src/lib/combat/__tests__/mob-vectors.json，給 src/lib/combat/monster.ts 對拍。
//
// internal 套件只能在 emulator 的 module 內 import，所以用 -overlay 把這支檔案「掛」進 emulator 的 go/ 樹，
// 不會在 emulator 的工作目錄寫任何檔案。在 genbu 根目錄執行（npm run combat:mob-vectors 就是這個）：
//
//	node scripts/combat/mob-vectors.mjs
package main

import (
	"encoding/json"
	"math/rand/v2"
	"os"

	"github.com/hanshino/tthol-emulator/go/internal/combat"
)

// recRand 記下每一次 IntN(n) 的 n 與結果，TS 測試照順序重播。
type recRand struct {
	r     *rand.Rand
	calls [][2]int
}

func (p *recRand) IntN(n int) int {
	v := p.r.IntN(n)
	p.calls = append(p.calls, [2]int{n, v})
	return v
}

type chanceCase struct {
	BaseHit, Dodge, Parry, Expected int
}

type physicalCase struct {
	Base, Mult, Level, Defence, Expected int
}

type hitCase struct {
	DamageMin, DamageMax, Hit, Critical int
	Level, Def, Dodge, Parry            int
	Calls                               [][2]int
	Kind                                int // 0 命中、1 重擊、3 沒打中
	Damage                              int
}

func main() {
	out := struct {
		Chance   []chanceCase   `json:"chance"`
		Physical []physicalCase `json:"physical"`
		Hit      []hitCase      `json:"hit"`
	}{}
	for _, hit := range []int{1, 20, 46, 48, 100, 300, 1200} {
		for _, dodge := range []int{0, 1, 30, 51, 61, 67, 90, 130, 400, 3000} {
			for _, parry := range []int{0, 1, 7, 30, 100, 150} {
				out.Chance = append(out.Chance, chanceCase{hit, dodge, parry, combat.MobNormalChance(hit, dodge, parry)})
			}
		}
	}
	for _, base := range []int{1, 17, 21, 250, 4000} {
		for _, mult := range []int{100, 200} {
			for _, level := range []int{1, 8, 20, 120} {
				for _, def := range []int{0, 3, 15, 47, 300} {
					out.Physical = append(out.Physical, physicalCase{base, mult, level, def, combat.Physical(base, mult, level, def, 0, true)})
				}
			}
		}
	}
	src := rand.New(rand.NewPCG(20261206, 1))
	for i := 0; i < 400; i++ {
		c := hitCase{
			DamageMin: 1 + src.IntN(60), Hit: 1 + src.IntN(200), Critical: src.IntN(12),
			Level: 1 + src.IntN(40), Def: src.IntN(120), Dodge: 1 + src.IntN(200), Parry: src.IntN(15),
		}
		c.DamageMax = c.DamageMin + src.IntN(10)
		r := &recRand{r: rand.New(rand.NewPCG(uint64(i), 7))}
		segs := combat.MobHit(&combat.Mob{Level: 5, DamageMin: c.DamageMin, DamageMax: c.DamageMax, BaseHit: c.Hit, CriticalHit: c.Critical},
			combat.Defender{Level: c.Level, Defence: c.Def, Dodge: c.Dodge, Parry: c.Parry}, nil, r)
		c.Calls, c.Kind, c.Damage = r.calls, segs[0].Kind, segs[0].Value
		out.Hit = append(out.Hit, c)
	}
	enc := json.NewEncoder(os.Stdout)
	enc.SetIndent("", " ")
	if err := enc.Encode(out); err != nil {
		panic(err)
	}
}
