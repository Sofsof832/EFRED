# Terms of Service — changes to publish (version 2026-10-04)

The live page `https://sofsof832.github.io/EFRED/terms-of-service.html` is **not in this repository**. It has German, English and Arabic sections — apply each block below in all three, in the section named in its heading. Each block is plain text that can be pasted into the existing HTML (paragraphs / bullet lists); headings follow the page's existing numbering.

Version: **2026-10-04** — the same value as `TERMS_VERSION` in `lib/legal.ts`, which new accounts explicitly accept at signup (checkbox). If the published wording changes materially after this date, update both together.

Status: **prepared, not published.**

Why: App Store Guideline 1.2 requires that users agree to terms making clear there is **no tolerance for objectionable content or abusive users**, plus ways to report, block and act on abuse. Every statement below describes what the app does as of 2026-10-04 (checked against the code); nothing promises a feature that doesn't exist. The suspension consequences assume `supabase/sql/user_suspension_extend.sql` has been executed.

---

## Section "3. Was du posten darfst" / "3. What You May Post" / "3. ما تقدر تنشره" — add at the top

**DE**

> **Null Toleranz:** EFRED duldet keine anstößigen Inhalte und keine missbräuchlichen Nutzer. Verboten sind insbesondere Hassrede, Diskriminierung, Belästigung, Mobbing, Drohungen, Beleidigungen und jedes andere Verhalten, das andere herabsetzt oder einschüchtert — in Antworten, Kommentaren, Profilfragen, Profilen und in Party-Räumen. Verstöße führen zur Entfernung der Inhalte und können zur Sperrung des Kontos führen (siehe „4. Moderation“).

**EN**

> **Zero tolerance:** EFRED does not tolerate objectionable content or abusive users. In particular, hate speech, discrimination, harassment, bullying, threats, insults and any other behaviour that demeans or intimidates others are prohibited — in answers, comments, profile questions, profiles and in party rooms. Violations lead to the content being removed and may lead to the account being suspended (see "4. Moderation").

**AR**

> **عدم التسامح مطلقًا:** لا يتسامح EFRED مع المحتوى المسيء أو المستخدمين المسيئين. يُحظر بشكل خاص خطاب الكراهية والتمييز والتحرش والتنمر والتهديد والإهانة وأي سلوك آخر يحط من الآخرين أو يخيفهم — في الإجابات والتعليقات وأسئلة الملف الشخصي والملفات الشخصية وغرف الحفلات. تؤدي المخالفات إلى إزالة المحتوى وقد تؤدي إلى تعليق الحساب (راجع „4. الإشراف على المحتوى“).

## Section "4. Moderation" / "4. Moderation" / "4. الإشراف على المحتوى" — replace with

**DE**

> - **Automatischer Filter:** Antworten, Kommentare und Profilfragen werden vor der Veröffentlichung automatisch auf verbotene Begriffe geprüft und bei einem Treffer nicht veröffentlicht.
> - **Melden:** Du kannst Inhalte jederzeit melden — Antworten über das Menü „⋯“ an der Antwort → „Melden“, Kommentare über das Menü „⋯“ am Kommentar → „Melden“, Profilfragen über das Symbol 🚩. Antworten und Kommentare, die von drei verschiedenen Nutzern gemeldet wurden, werden automatisch ausgeblendet.
> - **Prüfung:** Meldungen landen bei unseren Moderatoren. Wir prüfen sie zeitnah. Inhalte, die gegen diese Bedingungen verstoßen, entfernen wir; die Verfasserin bzw. der Verfasser wird darüber benachrichtigt. Die gemeldete Person erfährt nicht, wer gemeldet hat.
> - **Blockieren:** Du kannst jeden Nutzer blockieren — über das Menü „⋯“ an seiner Antwort, über das Menü „⋯“ an seinem Kommentar, über das Menü „⋯“ in seinem Profil oder direkt beim Melden. Danach gilt in beide Richtungen: Ihr könnt die Antworten des anderen nicht mehr kommentieren, nicht mehr auf Antworten oder Kommentare des anderen reagieren, einander nicht mehr folgen (bestehende Follows werden beendet), nicht mehr auf die Profilfrage des anderen antworten und euch gegenseitig keine Benachrichtigungen mehr auslösen. Du siehst seine Antworten und Kommentare nicht mehr, und eure bisherigen Benachrichtigungen werden dir nicht mehr angezeigt. Die blockierte Person wird nicht darüber informiert.
> - **Grenzen des Blockierens:** Eine Blockierung wirkt ab dem Zeitpunkt, an dem du sie setzt. Ältere Kommentare oder Reaktionen der blockierten Person können bestehen bleiben. Eine Blockierung trennt euch nicht automatisch, wenn ihr euch bereits im selben Party-Raum befindet — verlasse in diesem Fall den Raum.
> - **Blockierung aufheben:** im Profil des Nutzers über das Menü „⋯“ → „Blockierung aufheben“.
> - **Sperren:** Bei Verstößen gegen diese Bedingungen können wir Konten ohne Vorankündigung sperren. Eine Sperre gilt, bis ein Moderator sie aufhebt. Ein gesperrtes Konto kann keine Antworten, Kommentare, Reaktionen oder Profilfragen mehr veröffentlichen, anderen nicht mehr folgen, keine Fragen mehr vorschlagen, keine Party-Räume mehr erstellen oder betreten und in Party-Runden nicht mehr abstimmen. Lesen, Kontaktaufnahme mit dem Support und das Löschen des Kontos bleiben möglich.
> - **Kontakt:** Fragen zur Moderation, zu einer entfernten Antwort oder zu einer Sperre: siehe „9. Kontakt“ oder in der App unter Einstellungen → Support & Kontakt.

**EN**

> - **Automatic filter:** answers, comments and profile questions are automatically checked for prohibited terms before they are published and are not published if they match.
> - **Reporting:** you can report content at any time — answers via the "⋯" menu on the answer → "Report", comments via the "⋯" menu on the comment → "Report", profile questions via the 🚩 icon. Answers and comments reported by three different users are hidden automatically.
> - **Review:** reports go to our moderators. We review them promptly. We remove content that violates these terms and notify its author. The reported person is not told who reported them.
> - **Blocking:** you can block any user — via the "⋯" menu on their answer, the "⋯" menu on their comment, the "⋯" menu on their profile, or directly while reporting. Afterwards, in both directions: you can no longer comment on each other's answers, react to each other's answers or comments, follow each other (existing follows are ended), answer each other's profile question, or trigger notifications for each other. You no longer see their answers and comments, and your previous notifications from each other are no longer shown to you. The blocked person is not informed.
> - **Limits of blocking:** a block applies from the moment you set it. Older comments or reactions by the blocked person may remain. A block does not automatically separate you if you are already in the same party room — in that case, leave the room.
> - **Unblocking:** on the user's profile via the "⋯" menu → "Unblock".
> - **Suspension:** we may suspend accounts without notice for violations of these terms. A suspension remains in place until a moderator lifts it. A suspended account can no longer post answers, comments, reactions or profile questions, follow others, suggest questions, create or join party rooms, or vote in party rounds. Reading, contacting support and deleting the account remain possible.
> - **Contact:** questions about moderation, a removed answer or a suspension: see "9. Contact" or in the app under Settings → Support & contact.

**AR**

> - **فلتر تلقائي:** تُفحص الإجابات والتعليقات وأسئلة الملف الشخصي تلقائيًا بحثًا عن كلمات محظورة قبل النشر، ولا تُنشر إذا احتوت عليها.
> - **الإبلاغ:** يمكنك الإبلاغ عن المحتوى في أي وقت — عن الإجابات عبر قائمة „⋯“ في الإجابة ← „إبلاغ“، وعن التعليقات عبر قائمة „⋯“ في التعليق ← „إبلاغ“، وعن أسئلة الملف الشخصي عبر رمز 🚩. تُخفى الإجابات والتعليقات تلقائيًا عند إبلاغ ثلاثة مستخدمين مختلفين عنها.
> - **المراجعة:** تصل البلاغات إلى المشرفين لدينا. نراجعها بسرعة. نزيل المحتوى المخالف لهذه الشروط ونُبلغ صاحبه بذلك. لا يعرف الشخص المُبلَّغ عنه من قام بالإبلاغ.
> - **الحظر:** يمكنك حظر أي مستخدم — عبر قائمة „⋯“ في إجابته، أو قائمة „⋯“ في تعليقه، أو قائمة „⋯“ في ملفه الشخصي، أو مباشرة أثناء الإبلاغ. بعد ذلك، وفي الاتجاهين: لا يمكنكما التعليق على إجابات بعضكما، ولا التفاعل مع إجابات أو تعليقات بعضكما، ولا متابعة بعضكما (وتنتهي المتابعات القائمة)، ولا الإجابة على سؤال الملف الشخصي للآخر، ولا إرسال إشعارات لبعضكما. لن ترى إجاباته وتعليقاته بعد الآن، ولن تُعرض عليك إشعاراتكما السابقة. لا يتم إبلاغ الشخص المحظور بذلك.
> - **حدود الحظر:** يسري الحظر من لحظة تفعيله. قد تبقى التعليقات أو التفاعلات الأقدم للشخص المحظور. لا يفصل الحظر بينكما تلقائيًا إذا كنتما بالفعل في غرفة الحفلة نفسها — في هذه الحالة غادر الغرفة.
> - **إلغاء الحظر:** في الملف الشخصي للمستخدم عبر قائمة „⋯“ ← „إلغاء الحظر“.
> - **التعليق:** يجوز لنا تعليق الحسابات دون إشعار مسبق عند مخالفة هذه الشروط. يبقى التعليق ساريًا إلى أن يرفعه أحد المشرفين. لا يمكن للحساب المعلّق نشر إجابات أو تعليقات أو تفاعلات أو أسئلة ملف شخصي، ولا متابعة الآخرين، ولا اقتراح أسئلة، ولا إنشاء غرف حفلات أو الانضمام إليها، ولا التصويت في جولات الحفلة. تبقى القراءة والتواصل مع الدعم وحذف الحساب ممكنة.
> - **التواصل:** للأسئلة حول الإشراف أو إجابة تمت إزالتها أو تعليق الحساب: راجع „9. التواصل“ أو في التطبيق: الإعدادات ← الدعم والتواصل.

## Section "9. Kontakt" / "9. Contact" / "9. التواصل" — check, add if missing

**DE**

> In der App erreichst du uns unter Einstellungen → Support & Kontakt.

**EN**

> In the app, you can reach us under Settings → Support & contact.

**AR**

> داخل التطبيق يمكنك التواصل معنا عبر: الإعدادات ← الدعم والتواصل.

The email address on the page must stay identical to `SUPPORT_EMAIL` in `lib/legal.ts` (`Alswedsofyan@gmail.com`).

---

## Before publishing — verify

1. **Suspension list:** describes the behaviour once `supabase/sql/user_suspension_extend.sql` is executed (rooms, joining, voting, question suggestions). Execute it before publishing — or shorten the list to answers, comments, reactions, profile questions and follows.
2. **Block entry points** ("⋯" menus) exist from the next app build onward; the current store build 23 still shows the 🚩 icon on answers. Publish together with (or after) the build that contains them.
3. **Arabic wording:** have a native speaker proofread the AR blocks.
4. **Version:** if any wording changes before publishing, decide whether `TERMS_VERSION` (`2026-10-04`) needs a new date before the next build.
