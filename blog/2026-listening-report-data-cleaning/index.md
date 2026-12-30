# 2026 听歌总结番外篇——数据清洗踩坑记录

为了报告去做数据分析时，踩了很多坑，遂单独写一篇文章记录过程。原报告见 [2026 听歌总结——官方年报之外，我给自己写了一本听歌故事书](/blog/2026-listening-report/)。

<!-- more -->

## Part 1: artist 字段
### 1. 同一个洛天依，五种写法

| 写法 | 代表曲目 |
| --- | --- |
| `洛天依Official`（ID 906118） | [这里都是](https://music.163.com/#/artist?id=906118) |
| `洛天依`（ID 59655434） | [这里也都是](https://music.163.com/#/artist?id=59655434)  |
| `洛天依`（ID 0） | [致恩佩罗耶林](https://music.163.com/#/song?id=1314535082)、[月神](https://music.163.com/#/song?id=1429718149) |
| `洛天依V4`（ID 29723124） | [【洛天依V4】安娜的橱窗](https://music.163.com/#/song?id=539185993) |
| `洛天依（萌）` / `洛天依（凝）` / `洛天依AI`（均 ID 0） | [亲爱的（Love Elegia Ver.）](https://music.163.com/#/song?id=1356379328) 、[无理无智](https://music.163.com/#/song?id=2006202883)  |
| `洛天依 乐正绫`（ID 29864079） | (https://music.163.com/#/artist?id=29864079) |

### 2. 多人挤在同一个艺人字段

- [双星轨迹(初音未来×洛天依中文版)](https://music.163.com/#/song?id=1379273495)：艺人字段只有一个字符串 `初音ミク / 洛天依`。
- [流光乐夜](https://music.163.com/#/song?id=1346201529)：字段是 `洛天依 / 言和 / 星尘 / 墨清弦 / 乐正绫 / 心华 / Creuzer`，一个字符串塞进 7 个名字。
- [诗与没有他的远方](https://music.163.com/#/song?id=1371977501)：字段是 `/ 乐正绫 / 洛天依 / CARDINAL星海 / 星葵77`，开头还带前导斜杠。
- [玉人歌](https://music.163.com/#/song?id=505018894)：字段是 `乐正绫、洛天依`，用顿号分隔。

### 3. 歌手栏没有声库、歌名里有，关键词匹配还容易混淆的

- 真人翻唱：[白石溪（Cover 洛天依 / 乐正凌）](https://music.163.com/#/song?id=430787181)（歌手只有玄觞）、[桃花笑（Cover 洛天依+言和+乐正绫）](https://music.163.com/#/song?id=409649919)（歌手是双笙、封茗囧菌、安蕾尔）。
- 其他声库翻调：[零和Zero-Sum（V4萌·凝）【VOCALOID COVER】](https://music.163.com/#/song?id=1474825801)、[洛天依AI-初梦【ACE Studio Cover】](https://music.163.com/#/song?id=1973795577)；
- 只在标题里提到：[洛天依印象曲·华风夏韵](https://music.163.com/#/song?id=1965687934)；
- 纯伴奏：[洛天依AI-人间芳菲 伴奏版](https://music.163.com/#/song?id=1994061081)；
- 标题写了 feat.，歌手栏只写 P 主：[噗呦噗呦 feat.洛天依](https://music.163.com/#/song?id=487043366)
- 非正式称呼：[「天依&阿绫」横竖撇点折（翻自 米白）](https://music.163.com/#/song?id=1426450958)

### 4. 歌手、歌名都没有声库

- [粉色柠檬(南北极星Ver.)](https://music.163.com/#/song?id=444706848)
- [极昼之下](https://music.163.com/#/song?id=1933938754)
- [红尘寄雪](https://music.163.com/#/song?id=2079853924)（声库标到专辑里）

### 5. 被特定 UGC 歌单收录，但待确认准确声库

- [星月守护](https://music.163.com/#/song?id=1819423405)（收录于 [『南北组合唱』洛天依×乐正绫](https://music.163.com/#/playlist?id=985687229)）

### 6. 同名不同 ID 与歌手马甲

| 名字 | 艺人 ID 之一（本地关联曲数） | 艺人 ID 之二（本地关联曲数） | 核对到的例子 |
| --- | --- | --- | --- |
| 星尘 | [12046092](https://music.163.com/#/artist?id=12046092)（200 首） | [12626553](https://music.163.com/#/artist?id=12626553)（2 首） | 小 ID 的页面上挂着 [【星尘】破晓曙光](https://music.163.com/#/song?id=571826363) |
| 墨清弦 | [31630324](https://music.163.com/#/artist?id=31630324)（19 首） | [29789416](https://music.163.com/#/artist?id=29789416)（3 首） | [如意算盘 Vocal_墨清弦](https://music.163.com/#/song?id=1333172652) 的艺人栏明确指向后者 |
| 泠鸢yousa | [1047282](https://music.163.com/#/artist?id=1047282)（85 首） | [1004032](https://music.163.com/#/artist?id=1004032)（1 首） | 1 首的小号页面挂着 [Asking](https://music.163.com/#/song?id=30870808) |
| 雨狸 | [32914265](https://music.163.com/#/artist?id=32914265)（14 首） | [29688258](https://music.163.com/#/artist?id=29688258)（4 首） | 两边都是他的作品：一边挂 [泠重乞愿](https://music.163.com/#/song?id=413829225)，另一边挂 [象牙塔少女](https://music.163.com/#/song?id=1343197182) |
| FFF君 | [13148296](https://music.163.com/#/artist?id=13148296)（13 首） | [12665003](https://music.163.com/#/artist?id=12665003)（1 首） | 1 首的小号页面挂着 [追光使者](https://music.163.com/#/song?id=452824552) |

还有一种更折腾的「马甲」，是**名字和 ID 一起变**——平台或作者把马甲署名换回了本体:《Reply》（`3340114785`）在我写年报的那几天，艺人署名从 `kz`（ID [122595186](https://music.163.com/#/artist?id=122595186)）变成了 `livetune`（ID [20374](https://music.163.com/#/artist?id=20374)）。

## Part 2: 歌词署名
### 1. 挤在一起无分隔符

[荒原烧风](https://music.163.com/#/song?id=1900745974)、[心跳同步的时光-Memory Ver.](https://music.163.com/#/song?id=422427110)：

```lrc
[00:12.032]词曲编调混绘PV：凌忍
[00:00.00]词曲编调 : JUSF周存
```

以及让人纠结，要不要把 `伴奏` 和 `混音` 拆开的[老街北](https://music.163.com/#/song?id=1299289240)：

```lrc
[00:02.80]编曲/伴奏混音：闹闹丶
```

### 2. 装饰符号 + 异体字

[不归](https://music.163.com/#/song?id=1308082079)：

```lrc
[00:00.22]『编曲/溷音：阿原Adam』
[00:07.35]『调教：科林』
[00:10.43]『PV：鄢然@飞米映画』
```

### 3. 修饰性前、后缀

[少女十年旅途观后感](https://music.163.com/#/song?id=3419513386)：

```lrc
[00:10.710]高雅作曲： peiran
[00:11.670]实力演唱：星尘女士
```

### 4. 键字间空格

[兜售默契](https://music.163.com/#/song?id=2072872747)：

```lrc
[00:00.440]作 曲 苏佑雪
```

### 5. 双语并列键

```lrc
[03:00.156] 出品 Produced by:HOYO-MiX
```

### 6. 多作者分隔符

[阳山绝](https://music.163.com/#/song?id=458012938)、[邀春醉](https://music.163.com/#/song?id=2067158425)：

```lrc
[00:01.000] 作曲 : 純白P&litterzy
[00:01.809]作曲：雨巷独酌&天青
```

### 7. HTML 实体

[我将消散于明天](https://music.163.com/#/song?id=1412028550)（[api](https://ncm.vercel.dsy4567.icu/lyric?id=1412028550)）：

```lrc
[00:00.000] 作词 : KMA-恋语
[00:01.000] 作曲 : KMA-Yuu &amp; KMA-Roger
```

### 8. 台词行与协作者署名易混淆

[游春梦](https://music.163.com/#/song?id=1312732324) ：

```lrc
[00:25.72]绫：宿雨，柳岸踏歌近
[01:04.15]合：风吹絮轻，深院外子规声啼
```

### 9. 署名写在间奏

[今夜且贪欢](https://music.163.com/#/song?id=3358387975)：

```lrc
[01:53.603]如果世界太冷太荒诞
[01:55.629]就纵歌起舞 直到天边
[02:02.830]作曲：兰音Reine
[02:05.008]作词：兰音Reine
[02:07.236]演唱：兰音Reine
[02:11.842]编曲：兰音Reine
[02:14.214]混音：兰音Reine
[02:16.351]母带：兰音Reine
[02:19.503]来来来 今夜且贪欢
[02:21.586]抖一抖 心事全都翻篇
```

### 10. 其他漏识别的键

| 歌曲 | unmatched_keys | 说明 |
| --- | --- | --- |
| [你说](https://music.163.com/#/song?id=503470089) | `混缩`、`ＰＶ` | 全角 `ＰＶ` 没做 NFKC，半角别名匹配不上 |
| [坏人是不是你](https://music.163.com/#/song?id=1899989577) | `音响监督`、`音统` | 影视化职位没进表 |
| [残月雪(乐正绫)](https://music.163.com/#/song?id=412519083) | `solo`、`打击乐`、`马头琴` | 演奏细分 |
| [冻梦](https://music.163.com/#/song?id=2660859847) | `EG`、`Editor`、`Supervise`、`Voice` | 全英文缩写职位 |
