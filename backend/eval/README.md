# Detection accuracy

Measures how well the engines tell scams from genuine messages and links:
precision, recall, F1 and the false-positive rate, each with a 95% interval.

```bash
npm run eval                      # held-out samples, rules only
npm run eval -- --ai              # with the Workers AI opinion (needs wrangler login)
npm run eval -- --split tune      # samples we may adjust rules on, errors listed
npm run eval -- --data eval/examples --split all   # invented samples, to try it out
```

`--ai` sends each message to Cloudflare, as the live app does.

## Collecting samples

Put them in `eval/data/messages.csv` and `eval/data/links.csv`, with the same
columns as the files in `eval/examples/`. Excel and Google Sheets both work:
save as **CSV UTF-8**.

| Column | What goes in it |
| --- | --- |
| `id` | Any unique name, such as `m-001` |
| `text` or `url` | The message exactly as received, or the link |
| `label` | `scam` or `benign` |
| `category` | For scams, a category from PROJECT_PLAN.md §6. For genuine ones, a word such as `bank`, `delivery`, `personal` |
| `language` | `ar`, `en` or `mixed` |
| `sender` | Messages only: the sender name, such as `JAWWAL`. Leave out private numbers |
| `source` | Where it came from: `team`, `survey`, a public page. Required |

Rules that keep the result honest:

1. **Real samples only.** Do not write messages yourself, and do not copy the
   ones in the seed data or the tests: the rules were written around those.
2. **Collect genuine messages that look like scams**: bank notices, real
   verification codes, delivery updates, shop offers. Family chat alone makes
   the test too easy.
3. **Label before checking.** Two people label each sample without running it
   through Aman. Leave out the ones they disagree on.
4. **Remove personal data.** Replace names, phone numbers, card numbers and
   codes with stand-ins such as `[NAME]`. The run warns about long numbers and
   email addresses, but it does not catch names.
5. **Ask permission** before using a message somebody else received.

Aim for 100 scam and 100 genuine messages, and the same for links. Under 50 of
either, the report is marked preliminary.

`eval/data/` and `eval/results/` are ignored by git because the repository is
public. Share the files privately.

### للفريق: كيف نجمع العيّنات

- اجمعوا رسائل وروابط **حقيقية** فقط، ولا تؤلّفوا رسائل من عندكم.
- نحتاج رسائل احتيال ورسائل سليمة بالعدد نفسه تقريبًا: 100 من كل نوع.
- اختاروا رسائل سليمة تشبه الاحتيال: إشعارات البنك، رموز التحقق، التوصيل، العروض.
- احذفوا الأسماء وأرقام الهواتف والبطاقات والرموز، واكتبوا مكانها `[NAME]` أو `[PHONE]`.
- خذوا إذن صاحب الرسالة قبل استخدامها.
- يصنّف كل رسالة شخصان قبل فحصها في أمان، ونستبعد ما يختلفان عليه.

## How it is measured

- **Flagged** means the verdict was suspicious or dangerous (a score of 30 or
  more). The report also gives the figures for dangerous alone.
- **The split.** About 30% of samples are for adjusting rules and 70% are held
  out. The text of a sample decides which, so nobody picks. Results we publish
  come from the held-out part, and the run does not list its errors. Changing a
  rule after reading them would make the result meaningless.
- **No community reports.** The run uses an empty database, so it measures the
  engines alone.
