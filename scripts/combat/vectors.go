//go:build ignore

// 戰鬥公式的黃金測資：用 tthol-core 的 Go 實作（go/combat，emulator 與 headless 共用的那一份）產生
//
//	src/lib/combat/__tests__/vectors.json      玩家打怪，給 damage.ts 對拍
//	src/lib/combat/__tests__/mob-vectors.json  怪打玩家，給 monster.ts 對拍
//
// 只用 combat 套件的公開函式；沒公開的（各段傷害、固定加成）由 RawPlayerHit 的亂數紀錄涵蓋。
// 在 genbu 根目錄執行 npm run combat:vectors（scripts/combat/vectors.mjs），固定種子，同一個 core commit 產生同一份檔案。
package main

import (
	"bytes"
	"encoding/json"
	"math/rand/v2"
	"os"
	"path/filepath"

	"github.com/hanshino/tthol-core/go/combat"
)

// recRand 記下每一次 IntN(n) 的 n 與結果，TS 測試照順序重播。force 可以改成固定的結果。
type recRand struct {
	r     *rand.Rand
	force func(n int) (int, bool)
	calls [][2]int
}

func (p *recRand) IntN(n int) int {
	v := p.r.IntN(n)
	if p.force != nil {
		if f, ok := p.force(n); ok {
			v = f
		}
	}
	p.calls = append(p.calls, [2]int{n, v})
	return v
}

type vec struct {
	Fn       string   `json:"fn"`
	Args     []any    `json:"args"`
	Expected any      `json:"expected"`
	Rng      [][2]int `json:"rng,omitempty"`
}

func attackerJS(a combat.Attacker) map[string]any {
	return map[string]any{
		"level": a.Level, "atk": a.Atk, "matk": a.MAtk, "hit": a.Hit, "crit": a.Crit,
		"weaponMin": a.WeaponMin, "weaponMax": a.WeaponMax, "weaponType": a.WeaponType,
		"pweaponMin": a.PWeaponMin, "pweaponMax": a.PWeaponMax,
		"wis": a.Wis, "str": a.Str, "int": a.Int, "agi": a.Agi, "con": a.Con, "spent": a.Spent, "ammo": a.Ammo,
	}
}

func targetJS(t combat.Target) map[string]any {
	return map[string]any{"level": t.Level, "extraDef": t.ExtraDef, "magicDef": t.MagicDef, "baseDodge": t.BaseDodge}
}

func skillJS(s *combat.Skill) any {
	if s == nil {
		return nil
	}
	return map[string]any{
		"funcDmg": s.FuncDmg, "p1": s.P1, "p2": s.P2, "p3": s.P3, "p4": s.P4, "funcHitP1": s.FuncHitP1,
		"spendMp": s.SpendMP, "spendFlag": s.SpendFlag, "spendHp": s.SpendHP, "sureHit": s.SureHit,
	}
}

// 12 / 99 / 0 沒有自己的規則，走一般物攻。
var kinds = []int{3, 4, 6, 7, 8, 10, 14, 15, 16, 17, 18, 19, 48, 50, 51, 12, 99, 0}

func pick[T any](r *rand.Rand, xs ...T) T { return xs[r.IntN(len(xs))] }

func between(r *rand.Rand, lo, hi int) int { return lo + r.IntN(hi-lo+1) }

func genAttacker(r *rand.Rand) combat.Attacker {
	a := combat.Attacker{
		Level: between(r, 1, 250), Atk: r.IntN(3001), MAtk: r.IntN(3001),
		Hit:        pick(r, 0, 1, 50, 100, 270, 1_000_000, between(r, 1, 1500)),
		Crit:       pick(r, -20, 0, 30, 99, 100, 101, 250, r.IntN(151)),
		WeaponType: pick(r, "", "SWORD", "WHISK", "PUNCHER", "STAFF", "STING", "GREAT_SWORD"),
		Wis:        r.IntN(251), Str: r.IntN(251), Int: r.IntN(251), Agi: r.IntN(401), Con: r.IntN(251),
		Spent: r.IntN(12000),
	}
	switch r.IntN(6) {
	case 0: // 空手
	case 1:
		a.WeaponMin = r.IntN(1201)
		a.WeaponMax = a.WeaponMin + r.IntN(81)
	case 2:
		a.PWeaponMin = r.IntN(1201)
		a.PWeaponMax = a.PWeaponMin + r.IntN(81)
	case 3:
		a.WeaponMin, a.PWeaponMin = r.IntN(1201), r.IntN(1201)
		a.WeaponMax, a.PWeaponMax = a.WeaponMin+r.IntN(81), a.PWeaponMin+r.IntN(81)
	case 4: // 上限比下限小，或只有下限
		a.WeaponMin, a.WeaponMax = pick(r, 500, 300), pick(r, 400, 0)
		a.PWeaponMin, a.PWeaponMax = pick(r, 700, 200), pick(r, 650, 0)
	case 5: // 手甲加暗器
		a.WeaponType, a.WeaponMin, a.Ammo = "BOW", 1+r.IntN(1000), 1+r.IntN(200)
		a.WeaponMax = a.WeaponMin + r.IntN(30)
	}
	if r.IntN(7) == 0 { // 減益讓六圍變負：向下取整和截斷不同
		a.Wis, a.Str, a.Int, a.Agi = -r.IntN(120), -r.IntN(50), -r.IntN(50), -r.IntN(100)
	}
	return a
}

func genTarget(r *rand.Rand) combat.Target {
	return combat.Target{
		Level:     between(r, 1, 250),
		ExtraDef:  pick(r, 0, 1, 29, 92, 500, 1539, r.IntN(4001)),
		MagicDef:  pick(r, 0, 1, 40, 216, 700, r.IntN(4001)),
		BaseDodge: pick(r, 0, 1, 74, 100, 1198, r.IntN(601)),
	}
}

func genSkill(r *rand.Rand, kind int) *combat.Skill {
	return &combat.Skill{
		FuncDmg: kind,
		P1:      pick(r, 0, 100, 150, 420, 800, 1300, 1600, 1900, r.IntN(2501)),
		P2:      pick(r, 0, 0, 50, 150, 200, 240, 360, between(r, -100, 900)),
		P3:      pick(r, 0, 1, 2, 3, 4, 150), P4: pick(r, -10, 0, 25, 50, 75, 100, 130),
		FuncHitP1: pick(r, 0, 0, 50, 86, 87, 100, 200, 500),
		SpendMP:   r.IntN(401), SpendFlag: r.IntN(2), SpendHP: pick(r, 0, 8, 25, r.IntN(4000)),
		SureHit: r.IntN(8) == 0,
	}
}

type group struct {
	name  string
	cases []any
}

func playerCases() []any {
	r := rand.New(rand.NewPCG(20261229, 1))
	var out []any
	add := func(fn string, expected any, args ...any) {
		out = append(out, vec{Fn: fn, Args: args, Expected: expected})
	}

	for _, base := range []int{0, 1, 155, 2945, 30000} {
		for _, mult := range []int{0, 50, 100, 200, 1650} {
			for _, ld := range [][2]int{{1, 0}, {37, 29}, {156, 1539}, {250, 4000}} {
				add("physical", combat.Physical(base, mult, ld[0], ld[1], 0, true), base, mult, ld[0], ld[1])
			}
		}
	}
	for range 160 { // extra 為負時向下取整和截斷不同
		base, mult, level, def, extra, first := r.IntN(6001), r.IntN(2501), between(r, 1, 250), r.IntN(3001), between(r, -9000, 40000), r.IntN(2) == 0
		add("physical", combat.Physical(base, mult, level, def, extra, first), base, mult, level, def, extra, first)
	}
	for range 60 {
		p1, p2, p3, m, a := r.IntN(2001), between(r, -200, 900), r.IntN(301), r.IntN(4001), r.IntN(4001)
		add("ignoreDefence", combat.IgnoreDefence(p1, p2, p3, m, a), p1, p2, p3, m, a)
	}
	// 命中曲線：每個轉折點前後各一點，加上隨機
	for _, ratio := range []int{0, 699, 700, 701, 799, 800, 801, 849, 850, 851, 899, 900, 901, 949, 950, 999, 1000, 1001, 1249, 1250, 1999, 2000, 2001, 3999, 4000, 9999} {
		for _, w := range []string{"SWORD", "STING"} {
			add("normalChance", combat.NormalChance(ratio, 1000, w), ratio, 1000, w)
		}
		add("skillChance", combat.SkillChance(ratio, 1000, 0), ratio, 1000, 0)
	}
	for range 120 {
		hit, dodge, pct := r.IntN(1500), r.IntN(1200), pick(r, 0, 50, 86, 87, 100, 200, 500)
		w := pick(r, "", "STING", "GREAT_SWORD")
		add("normalChance", combat.NormalChance(hit, dodge, w), hit, dodge, w)
		add("skillChance", combat.SkillChance(hit, dodge, pct), hit, dodge, pct)
	}
	for _, c := range []int{-100, -1, 0, 1, 30, 99, 100, 101, 250} {
		add("critChance", combat.CritChance(c), c)
	}
	for _, w := range []int{-5, 0, 1, 10, 15, 20, 25, 49, 50, 60, 95, 100, 105, 123, 133, 300} {
		add("wisSteps", combat.WisSteps(w), w)
	}
	for range 30 {
		s, m := genSkill(r, 0), r.IntN(80000)
		add("mpCost", combat.MPCost(s, m), skillJS(s), m)
		add("hpCost", combat.HPCost(s, m), skillJS(s), m)
	}

	// 一次攻擊：前幾種模式把亂數釘死，確保命中、重擊、武器高低點都走到
	zero := func(int) (int, bool) { return 0, true }
	last := func(n int) (int, bool) { return n - 1, true }
	low := func(n int) (int, bool) { return 0, n != 100 } // 只釘武器傷害，百分比照抽
	high := func(n int) (int, bool) { return n - 1, n != 100 }
	modes := []func(int) (int, bool){nil, zero, low, last, nil, high}
	for _, kind := range append([]int{-1, -1, -1}, kinds...) {
		for i := range 24 {
			a, t := genAttacker(r), genTarget(r)
			if i%3 != 0 {
				a.Hit = 1_000_000 // 多數打得中，傷害才驗得到
			}
			var s *combat.Skill
			if kind >= 0 {
				s = genSkill(r, kind)
			}
			ja, jt, js := attackerJS(a), targetJS(t), skillJS(s)
			add("hitChance", combat.HitChance(&a, &t, s), ja, jt, js)
			add("defenceOf", combat.DefenceOf(&a, &t, s), ja, jt, js)
			rec := &recRand{r: rand.New(rand.NewPCG(r.Uint64(), 7)), force: modes[i%len(modes)]}
			segs := [][2]int{}
			for _, g := range combat.RawPlayerHit(&a, &t, s, rec) {
				segs = append(segs, [2]int{g.Kind, g.Value})
			}
			out = append(out, vec{Fn: "playerHit", Args: []any{ja, jt, js}, Expected: segs, Rng: rec.calls})
		}
	}
	return out
}

type chanceCase struct{ BaseHit, Dodge, Parry, Expected int }

type hitCase struct {
	DamageMin, DamageMax, Hit, Critical int
	Level, Def, Dodge, Parry            int
	Calls                               [][2]int
	Kind                                int // 0 命中、1 重擊、3 沒打中
	Roll                                int // 傷害的 roll，沒打中為 0
}

func mobCases() []group {
	var chance, hits []any
	for _, hit := range []int{1, 20, 46, 48, 100, 300, 1200} {
		for _, dodge := range []int{0, 1, 30, 51, 61, 67, 90, 130, 400, 3000} {
			for _, parry := range []int{0, 7, 30, 150} {
				chance = append(chance, chanceCase{hit, dodge, parry, combat.MobNormalChance(hit, dodge, parry)})
			}
		}
	}
	src := rand.New(rand.NewPCG(20261229, 2))
	for i := range 300 {
		c := hitCase{
			DamageMin: 1 + src.IntN(60), Hit: 1 + src.IntN(200), Critical: src.IntN(40), Level: 1 + src.IntN(40),
			Def: src.IntN(120), Dodge: 1 + src.IntN(200), Parry: src.IntN(15),
		}
		c.DamageMax = c.DamageMin + src.IntN(10)
		rec := &recRand{r: rand.New(rand.NewPCG(uint64(i), 7))}
		segs := combat.MobHit(&combat.Mob{Level: 1 + src.IntN(40), DamageMin: c.DamageMin, DamageMax: c.DamageMax, BaseHit: c.Hit, CriticalHit: c.Critical},
			combat.Defender{Level: c.Level, Defence: c.Def, Dodge: c.Dodge, Parry: c.Parry}, nil, rec)
		c.Calls, c.Kind = rec.calls, segs[0].Kind
		if c.Kind != combat.MobMiss {
			c.Roll = c.DamageMin + rec.calls[len(rec.calls)-1][1] // roll 是最後一次抽籤
		}
		hits = append(hits, c)
	}
	return []group{{"chance", chance}, {"hit", hits}}
}

func must[T any](v T, err error) T {
	if err != nil {
		panic(err)
	}
	return v
}

// write 寫成 {"tthol_core_commit":…,"<name>":[一案一行],…}，重新產生後 diff 看得出是哪幾案變了。
func write(path, commit string, groups ...group) {
	var b bytes.Buffer
	b.WriteString("{\n\"tthol_core_commit\": " + string(must(json.Marshal(commit))))
	for _, g := range groups {
		b.WriteString(",\n\"" + g.name + "\": [\n")
		for i, c := range g.cases {
			if i > 0 {
				b.WriteString(",\n")
			}
			b.Write(must(json.Marshal(c)))
		}
		b.WriteString("\n]")
	}
	b.WriteString("\n}\n")
	if err := os.WriteFile(path, b.Bytes(), 0o644); err != nil {
		panic(err)
	}
}

// 參數：輸出資料夾、tthol-core 的 commit。
func main() {
	dir := os.Args[1]
	write(filepath.Join(dir, "vectors.json"), os.Args[2], group{"cases", playerCases()})
	write(filepath.Join(dir, "mob-vectors.json"), os.Args[2], mobCases()...)
}
