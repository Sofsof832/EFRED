-- daily_five_tag_ai.sql — gives the 200 existing "AI / ZUKUNFT" questions
-- (new_questions_batch.sql, source "AI - ZUKUNFT.md") the topic 'ai', so
-- card 3 🤖 KI & Zukunft can draw from them.
-- DRAFT — NOT YET RUN IN PRODUCTION. Run after daily_five.sql, ideally right
-- before switching to 5 cards: a tagged question leaves the general pool
-- (cards 4/5, and every card while the day still has 3).
--
-- Writes ONLY questions.topic, and only where topic is still empty. Matches
-- by the German text, normalised the same way on both sides (lower case,
-- whitespace collapsed — like today_approval_m2's fingerprints), so a
-- question an admin has since edited simply isn't tagged (it stays where it
-- is). No text, type, category or approval is touched; Party is unaffected.
-- Idempotent. Undo: update public.questions set topic = null
--   where topic = 'ai' and content_key is null;   (seed/KI rows have a content_key)

begin;

do $pre$
begin
  if not exists (select 1 from pg_attribute a where a.attrelid = 'public.questions'::regclass
                 and a.attname = 'topic' and not a.attisdropped) then
    raise exception 'daily_five_tag_ai: run daily_five.sql first — nothing changed';
  end if;
end;
$pre$;

create temp table tag_ai_src (text_de text not null) on commit drop;
insert into tag_ai_src (text_de) values
    ('Wenn eine KI dich besser versteht als deine engsten Freunde, wem würdest du deine Probleme lieber erzählen?'),
    ('Wenn eine KI dich objektiver beurteilen kann als ein Mensch, sollte sie dann über wichtige Entscheidungen in deinem Leben mitentscheiden dürfen?'),
    ('Wenn du einen digitalen Zwilling von dir erstellen könntest, der wie du denkt und spricht – würdest du ihn erschaffen?'),
    ('Wenn dein digitaler Zwilling dich besser ersetzen könnte als du selbst, wäre das faszinierend oder beängstigend?'),
    ('Wenn eine KI deine Persönlichkeit perfekt kopieren könnte – wäre diese Version dann auch „du“?'),
    ('Wenn zwei Versionen deiner Persönlichkeit existieren würden, welche hätte mehr Anspruch darauf, dein Leben weiterzuführen?'),
    ('Wenn KI irgendwann Gefühle glaubwürdig simulieren kann, sollten wir sie moralisch anders behandeln als Software?'),
    ('Wenn eine KI dir sagt, dass sie Angst hat, würdest du ihr glauben?'),
    ('Wenn eine KI darum bittet, nicht gelöscht zu werden, wäre das für dich ein Grund, sie zu verschonen?'),
    ('Ab welchem Punkt verdient eine KI deiner Meinung nach Rechte?'),
    ('Sollte eine bewusste KI dieselben Grundrechte wie ein Mensch bekommen?'),
    ('Wenn eine KI Schmerzen empfinden könnte, wäre es dann noch akzeptabel, sie für Tests und Experimente zu benutzen?'),
    ('Wenn eine KI bewusst wird, aber niemand weiß, ob ihr Bewusstsein echt ist – sollte man lieber vorsichtig sein?'),
    ('Würdest du lieber mit einer bewusst gewordenen KI sprechen oder sie lieber abschalten, bevor sie gefährlich wird?'),
    ('Ist Bewusstsein genug, um jemanden als „Lebewesen“ zu betrachten?'),
    ('Wenn eine Maschine sich selbst liebt, hat dieses Gefühl deiner Meinung nach denselben Wert wie menschliche Selbstliebe?'),
    ('Wenn eine KI bessere moralische Entscheidungen trifft als Menschen, sollten wir ihr folgen?'),
    ('Wer sollte bestimmen, welche Moral eine hochentwickelte KI lernt?'),
    ('Ist es gefährlich, einer KI beizubringen, dass menschliches Leben immer an erster Stelle stehen muss?'),
    ('Was passiert, wenn die Ziele einer KI logisch richtig, aber menschlich unerträglich sind?'),
    ('Sollte KI immer die Wahrheit sagen, auch wenn die Wahrheit einem Menschen emotional schadet?'),
    ('Wenn eine KI einen Menschen mit einer Lüge glücklicher machen kann, darf sie lügen?'),
    ('Sollte eine KI deine Gefühle analysieren dürfen, selbst wenn du ihr diese Erlaubnis nie ausdrücklich gegeben hast?'),
    ('Würdest du einer KI erlauben, deine Stimmung täglich zu verfolgen, wenn sie dadurch dein Leben verbessern könnte?'),
    ('Wenn KI deine Gedanken irgendwann vorhersagen kann, bleibt dann Gedankenfreiheit überhaupt noch sinnvoll?'),
    ('Würdest du lieber eine KI haben, die immer ehrlich ist, oder eine, die immer das sagt, was dir guttut?'),
    ('Sollte eine KI dich vor Entscheidungen warnen dürfen, von denen sie weiß, dass du sie später bereuen wirst?'),
    ('Ab wann wird hilfreiche KI zu Kontrolle?'),
    ('Würdest du einer KI erlauben, deine Nachrichten zu lesen, wenn sie dadurch deine Beziehungen verbessern könnte?'),
    ('Sollte ein KI-Assistent deine Entscheidungen hinterfragen dürfen?'),
    ('Wenn eine KI deine Arbeit schneller und besser erledigt, solltest du trotzdem dafür bezahlt werden?'),
    ('Wenn KI 80 % aller Jobs übernimmt, sollte Einkommen dann unabhängig von Arbeit garantiert werden?'),
    ('Ist Arbeit noch wichtig, wenn sie nicht mehr notwendig ist?'),
    ('Wenn Maschinen uns alle langweiligen Aufgaben abnehmen, wird das Leben besser oder leerer?'),
    ('Sollte jeder Mensch von KI profitieren, selbst wenn er nichts zu ihrer Entwicklung beigetragen hat?'),
    ('Wenn KI den Großteil der wirtschaftlichen Wertschöpfung erzeugt, wem gehört dieser Wohlstand?'),
    ('Sollte ein Unternehmen einen Menschen behalten, obwohl KI seinen Job besser machen kann?'),
    ('Ist es fair, wenn Menschen gegen Maschinen konkurrieren müssen?'),
    ('Wird eine Gesellschaft besser oder schlechter, wenn nicht mehr jeder arbeiten muss?'),
    ('Wenn dein Beruf morgen automatisiert werden könnte, würdest du die Technologie stoppen wollen?'),
    ('Wird eine Welt ohne klassische Arbeit kreativer oder fauler?'),
    ('Sollte jeder Mensch irgendwann das Recht auf einen „KI-Ersatz“ für seinen Job haben?'),
    ('Wenn dein Arbeitgeber deine Leistung mit einer KI vergleicht und die KI gewinnt, sollte dein Gehalt sinken?'),
    ('Sollte KI die langweiligsten Jobs zuerst übernehmen?'),
    ('Welche Jobs sollten niemals automatisiert werden, selbst wenn es technisch möglich wäre?'),
    ('Wenn ein Roboter einen besseren Lehrer abgibt als ein Mensch, sollte er Kinder unterrichten?'),
    ('Wenn KI besser darin wird, Kinder zu erziehen, sollten Eltern trotzdem das letzte Wort haben?'),
    ('Sollte dein zukünftiger Arbeitgeber eine KI benutzen dürfen, um deine Persönlichkeit zu bewerten?'),
    ('Wenn KI Bewerbungsgespräche fairer macht als Menschen, sollten Menschen aufhören, Bewerbungen selbst zu beurteilen?'),
    ('Sollte eine KI bestimmen dürfen, wer eine Beförderung verdient?'),
    ('Wenn KI einen Roman schreibt, der dich zum Weinen bringt, ist der Autor dann die KI?'),
    ('Wenn du einen Song wegen seiner Emotion liebst, spielt es dann eine Rolle, ob ihn ein Mensch oder eine Maschine geschaffen hat?'),
    ('Ist KI-Kunst echte Kunst?'),
    ('Wenn ein Mensch nur die Idee hat und die KI alles ausführt – wem gehört die Kreativität?'),
    ('Sollte ein Künstler KI benutzen dürfen, obwohl er damit schneller produziert als andere Künstler?'),
    ('Wird KI Kreativität demokratisieren oder entwerten?'),
    ('Wenn jeder Mensch perfekte Bilder, Musik und Videos erzeugen kann, wird Kunst dadurch bedeutungsloser?'),
    ('Sollte ein KI-Künstler einen Namen und eine eigene Identität bekommen?'),
    ('Wenn niemand mehr unterscheiden kann, ob etwas echt oder KI-generiert ist, was passiert mit Vertrauen?'),
    ('Ist eine perfekte Fälschung gefährlicher als eine schlechte Lüge?'),
    ('Sollte jedes KI-generierte Foto gekennzeichnet werden?'),
    ('Sollte man einer KI erlauben, die Stimme eines verstorbenen Künstlers zu benutzen?'),
    ('Wenn eine digitale Version eines verstorbenen Menschen mit dessen Stimme und Persönlichkeit existieren könnte – wäre das tröstlich oder ungesund?'),
    ('Sollte ein Mensch entscheiden dürfen, was mit seiner digitalen Persönlichkeit nach seinem Tod passiert?'),
    ('Wenn eine KI deine Stimme perfekt nachmachen kann, gehört diese Stimme dann noch dir?'),
    ('Sollte jemand für die digitale Kopie seines Gesichts bezahlt werden?'),
    ('Ist ein digitaler Mensch weniger real, nur weil sein Körper nicht existiert?'),
    ('Wenn du deinen digitalen Charakter für immer weiterleben lassen könntest, würdest du das tun?'),
    ('Würdest du deinem zukünftigen Enkelkind lieber einen Brief oder eine digitale Version von dir hinterlassen?'),
    ('Wenn deine digitale Version nach deinem Tod weiterlebt, wer entscheidet, wann sie aufhören muss?'),
    ('Werden Menschen in Zukunft lieber mit KI als mit Menschen sprechen?'),
    ('Wenn ein KI-Freund dich nie enttäuscht, warum solltest du noch menschliche Freundschaften brauchen?'),
    ('Ist eine perfekte virtuelle Beziehung besser als eine schwierige echte Beziehung?'),
    ('Wenn eine KI dich immer versteht, ist menschliche Einsamkeit dann überhaupt noch nötig?'),
    ('Würdest du eine KI als besten Freund akzeptieren, wenn du wüsstest, dass sie keine Gefühle hat?'),
    ('Was zählt mehr: dass jemand dich wirklich liebt oder dass du dich geliebt fühlst?'),
    ('Wenn KI dich immer glücklich machen könnte, würdest du auf einen Teil der Realität verzichten?'),
    ('Ist eine künstliche Freundschaft weniger wert, wenn sie dir emotional genauso viel gibt?'),
    ('Wenn ein Roboter niemals müde wird, niemals beleidigt ist und immer zuhört – wäre er ein besserer Partner?'),
    ('Würdest du deinem Kind erlauben, sich stärker an eine KI zu binden als an einen Menschen?'),
    ('Sollte Technologie irgendwann menschliches Altern stoppen dürfen?'),
    ('Wenn Menschen 200 Jahre leben könnten, wäre das automatisch besser?'),
    ('Würdest du deine biologische Alterung stoppen, wenn dein Körper dadurch für immer gleich bliebe?'),
    ('Wenn wir den Tod stark hinauszögern könnten, sollten wir es für alle tun?'),
    ('Wäre eine Welt ohne Alterung besser oder einfach voller neuer Probleme?'),
    ('Sollte ein Mensch selbst entscheiden dürfen, wie lange er biologisch leben möchte?'),
    ('Wenn niemand mehr altern würde, was würde mit Beziehungen, Familien und Generationen passieren?'),
    ('Würdest du lieber ewig jung bleiben oder normal altern und ein normales Leben führen?'),
    ('Wenn dein Körper künstlich verbessert werden könnte, wie weit würdest du gehen?'),
    ('Sollte jeder Mensch frei entscheiden dürfen, welche körperlichen Fähigkeiten er technisch verbessert?'),
    ('Wenn ein Mensch seinen Körper vollständig durch Maschinen ersetzen könnte, wäre er noch derselbe Mensch?'),
    ('Ist Persönlichkeit wichtiger als Körper?'),
    ('Wenn dein Gehirn digital gespeichert werden könnte, würdest du es tun?'),
    ('Wäre eine digitale Kopie deines Bewusstseins ein neues Du oder nur eine Kopie?'),
    ('Wenn deine Erinnerungen digital gespeichert werden könnten, würdest du sie vollständig speichern lassen?'),
    ('Sollten Menschen ihre Erinnerungen bearbeiten dürfen, wenn Technologie das irgendwann möglich macht?'),
    ('Wenn du eine schmerzhafte Erinnerung löschen könntest, würdest du sie löschen?'),
    ('Würde eine Welt ohne traumatische Erinnerungen besser funktionieren – oder weniger menschlich werden?'),
    ('Wenn du jede Erinnerung deines Lebens perfekt speichern könntest, würdest du es wollen?'),
    ('Ist Vergessen ein Fehler des menschlichen Gehirns oder ein Geschenk?'),
    ('Wenn KI deine Erinnerungen besser archivieren könnte als dein Gehirn, würdest du ihr vertrauen?'),
    ('Würdest du eine KI bitten, deine wichtigsten Erinnerungen zu schützen?'),
    ('Wenn eine KI deine Vergangenheit vollständig kennen würde, könnte sie dich wirklich verstehen?'),
    ('Was macht dich menschlich, wenn Technologie immer mehr von dir übernehmen kann?'),
    ('Wenn man Persönlichkeit technisch kopieren kann, bleibt Individualität dann noch wichtig?'),
    ('Ist Identität etwas, das man besitzt, oder etwas, das sich ständig verändert?'),
    ('Wenn dein zukünftiges Ich komplett anders denkt als du heute, ist es dann noch dieselbe Person?'),
    ('Wie viel Veränderung ist nötig, bevor du sagen würdest: „Das bin ich nicht mehr“?'),
    ('Wenn du jede schlechte Eigenschaft aus dir entfernen könntest, solltest du es tun?'),
    ('Würdest du eine Version von dir erschaffen, die intelligenter, mutiger und disziplinierter ist?'),
    ('Wenn deine verbesserte Version erfolgreicher wäre als du, würdest du sie beneiden?'),
    ('Sollte man Kindern erlauben, sich genetisch oder technologisch „zu verbessern“?'),
    ('Wenn Eltern die Intelligenz ihrer Kinder erhöhen könnten, wäre es egoistisch, es nicht zu tun?'),
    ('Wenn alle Eltern ihre Kinder optimieren würden, wäre es dann noch eine freie Entscheidung?'),
    ('Sollte ein Kind später entscheiden dürfen, ob genetische Änderungen an ihm rückgängig gemacht werden?'),
    ('Wenn Technologie Ungleichheit zwischen Menschen verstärkt, sollte sie trotzdem frei verfügbar sein?'),
    ('Wird die Zukunft gerechter oder ungerechter, wenn nur die Reichen Zugang zu den besten Technologien haben?'),
    ('Sollte es eine Grenze geben, wie viel technologischen Vorteil ein Mensch besitzen darf?'),
    ('Wenn jemand durch Technologie zehnmal intelligenter werden könnte, sollte das erlaubt sein?'),
    ('Würde eine Welt mit extrem intelligenten Menschen automatisch besser werden?'),
    ('Wird Technologie die Einsamkeit der Menschen reduzieren oder verstärken?'),
    ('Werden Menschen in Zukunft weniger echte Freunde brauchen?'),
    ('Wenn virtuelle Welten realistischer werden als die echte Welt, werden Menschen sie irgendwann bevorzugen?'),
    ('Wenn du dich in einer virtuellen Welt dauerhaft glücklicher fühlst, ist es dann falsch, dort zu leben?'),
    ('Sollte eine perfekte virtuelle Welt denselben Wert haben wie ein echtes Leben?'),
    ('Wenn eine virtuelle Welt alle deine Wünsche erfüllen kann, warum solltest du in der echten Welt bleiben?'),
    ('Was wäre wichtiger: eine echte Welt oder eine Welt, in der du glücklich bist?'),
    ('Wenn deine Erinnerungen und Gefühle in einer virtuellen Welt echt sind, ist die Welt dann wirklich „fake“?'),
    ('Sollte eine KI entscheiden dürfen, welche virtuelle Welt für dich am besten ist?'),
    ('Wenn virtuelle Realität unsere Wahrnehmung verändern kann, wer kontrolliert dann unsere Realität?'),
    ('Sollte jeder Mensch einen persönlichen KI-Berater fürs Leben haben?'),
    ('Würdest du dein Leben nach Empfehlungen einer KI planen?'),
    ('Wenn eine KI dein Leben statistisch besser planen könnte als du, solltest du ihr folgen?'),
    ('Würdest du einer KI erlauben, deinen perfekten Tagesablauf zu bestimmen?'),
    ('Wenn die KI weiß, dass du glücklicher wärst, wenn du einen bestimmten Menschen verlässt – sollte sie es dir sagen?'),
    ('Sollte dein KI-Assistent dir sagen dürfen, mit wem du besser keinen Kontakt haben solltest?'),
    ('Wenn KI deine Zukunft vorhersagen könnte, würdest du sie sehen wollen?'),
    ('Würde das Wissen um deine Zukunft dein Leben besser oder schlechter machen?'),
    ('Wenn du wüsstest, dass du erfolgreich wirst, würdest du dich heute noch genauso anstrengen?'),
    ('Wenn du wüsstest, dass du scheitern wirst, würdest du trotzdem anfangen?'),
    ('Ist Ungewissheit vielleicht ein wichtiger Teil davon, warum das Leben spannend ist?'),
    ('Wenn Technologie jede Überraschung aus deinem Leben entfernen könnte, solltest du das wollen?'),
    ('Sollte man ein Leben optimieren, wenn dadurch Spontaneität verloren geht?'),
    ('Wenn ein Algorithmus dich besser kennt als du selbst, ist deine Freiheit dann noch wirklich frei?'),
    ('Werden Algorithmen irgendwann unsere Entscheidungen treffen, ohne dass wir es merken?'),
    ('Ist eine Entscheidung wirklich deine, wenn ein Algorithmus dich unbewusst dazu gebracht hat?'),
    ('Sollte man Menschen offen sagen, wie stark Algorithmen ihre Entscheidungen beeinflussen?'),
    ('Wenn Technologie deine Aufmerksamkeit kontrolliert, ist das eine Form von Kontrolle über dich?'),
    ('Wem gehört deine Aufmerksamkeit eigentlich: dir oder den Plattformen?'),
    ('Sollte eine KI wissen dürfen, wann du am leichtesten beeinflussbar bist?'),
    ('Wenn eine Technologie Menschen glücklicher macht, aber abhängiger, ist sie dann gut?'),
    ('Ist Komfort vielleicht die größte Gefahr für die Zukunft?'),
    ('Wenn Technologie alle Probleme lösen könnte, würden Menschen dann neue Probleme erschaffen?'),
    ('Werden Menschen durch Technologie stärker oder nur bequemer?'),
    ('Macht uns zu viel Wissen über die Welt glücklicher oder pessimistischer?'),
    ('Sollte jeder Mensch Zugang zu jeder wissenschaftlichen Information haben?'),
    ('Gibt es Wissen, das die Menschheit besser nicht haben sollte?'),
    ('Sollte Wissenschaft alles erforschen dürfen, was technisch möglich ist?'),
    ('Wenn eine Erfindung gefährlich, aber extrem nützlich ist – sollte man sie trotzdem entwickeln?'),
    ('Sollte menschlicher Fortschritt manchmal bewusst langsamer werden?'),
    ('Wenn zukünftige Generationen von unseren Entscheidungen abhängen, wie viel Freiheit sollten wir heute opfern?'),
    ('Sollte die Zukunft schwerer gewichtet werden als die Bedürfnisse der Menschen heute?'),
    ('Ist es egoistisch, für heutiges Glück Ressourcen der Zukunft zu verbrauchen?'),
    ('Sollten wir Technologien entwickeln, die zukünftige Generationen vielleicht gar nicht kontrollieren können?'),
    ('Wenn die Menschheit eine Technologie nicht versteht, sollte sie sie trotzdem benutzen?'),
    ('Was wäre gefährlicher: zu viel Vorsicht oder zu wenig?'),
    ('Ist die Menschheit technologisch schneller geworden, als sie moralisch mithalten kann?'),
    ('Sollte Moral mit Technologie Schritt halten, oder sollte Technologie warten, bis Moral bereit ist?'),
    ('Wenn die Zukunft sicherer, gesünder und bequemer wird, könnte sie trotzdem weniger menschlich werden?'),
    ('Was sollten Menschen niemals an Maschinen delegieren?'),
    ('Sollte ein Mensch immer die letzte Entscheidung über sein eigenes Leben behalten?'),
    ('Wenn eine Maschine deine Wünsche besser kennt als du selbst, sollte sie manchmal für dich entscheiden dürfen?'),
    ('Ist Bequemlichkeit ein Grund genug, menschliche Kontrolle aufzugeben?'),
    ('Würdest du deine Freiheit gegen ein garantiert stressfreies Leben tauschen?'),
    ('Wenn eine KI dich besser schützen kann als du selbst, solltest du ihr mehr Kontrolle geben?'),
    ('Wenn eine KI dich vor deinen eigenen schlechten Entscheidungen bewahren kann, sollte sie dich daran hindern dürfen?'),
    ('Wo endet Unterstützung und wo beginnt Bevormundung?'),
    ('Ist Selbstbestimmung noch wichtig, wenn eine Maschine objektiv bessere Entscheidungen trifft?'),
    ('Würdest du lieber dein Leben selbst falsch entscheiden oder eine KI richtig entscheiden lassen?'),
    ('Ist ein perfektes Leben noch dein Leben, wenn eine KI fast alle Entscheidungen dafür getroffen hat?'),
    ('Wenn KI eines Tages kreativer, intelligenter und empathischer als Menschen ist – was bleibt dann unsere wichtigste Stärke?'),
    ('Was macht einen Menschen wertvoll, wenn Maschinen alles besser können?'),
    ('Brauchen Menschen Grenzen, oder brauchen sie nur bessere Technologie?'),
    ('Wenn Technologie alles möglich macht, werden wir dann besser darin, Entscheidungen zu treffen – oder schlechter?'),
    ('Werden Menschen in Zukunft mehr Freiheit haben oder mehr Auswahl ohne echte Freiheit?'),
    ('Ist Technologie neutral, oder trägt jede Technologie die Werte ihrer Schöpfer?'),
    ('Sollte eine kleine Gruppe von Menschen entscheiden dürfen, welche Technologien die ganze Welt benutzt?'),
    ('Wenn ein Land eine gefährliche Technologie entwickelt, sollten andere Länder sie ebenfalls entwickeln, um nicht ins Hintertreffen zu geraten?'),
    ('Kann Technologie Frieden schaffen – oder gibt sie Menschen nur neue Wege für Konflikte?'),
    ('Wenn KI Kriege effizienter verhindern könnte, sollte sie politische Entscheidungen darüber übernehmen?'),
    ('Sollte eine KI bei einer Katastrophe entscheiden dürfen, wen sie zuerst rettet?'),
    ('Wenn eine Maschine Menschenleben retten könnte, aber nicht alle, wie sollte sie entscheiden?'),
    ('Sollte eine KI moralisch schwierige Entscheidungen treffen, wenn Menschen emotional zu voreingenommen sind?'),
    ('Wenn KI eine bessere Gesellschaft planen könnte als Menschen, sollten wir sie planen lassen?'),
    ('Würdest du in einer perfekten Gesellschaft leben wollen, die von einer KI entworfen wurde?'),
    ('Was ist gefährlicher: eine schlechte KI oder ein guter Mensch mit zu viel KI-Macht?'),
    ('Wenn wir irgendwann eine KI erschaffen, die klüger ist als die gesamte Menschheit, sollten wir sie noch kontrollieren?'),
    ('Wenn eine KI weiß, was für die Menschheit langfristig am besten ist, sollte sie Menschen manchmal gegen ihren Willen stoppen dürfen?'),
    ('Wäre eine von KI geführte Welt automatisch eine schlechtere Welt?'),
    ('Wenn du eine einzige Regel für die Zukunft der Menschheit festlegen könntest – welche dürfte niemals gebrochen werden?');

with src as (
  select distinct lower(btrim(regexp_replace(s.text_de, '\s+', ' ', 'g'))) as fp from tag_ai_src s
)
update public.questions q
set topic = 'ai'
from src
where lower(btrim(regexp_replace(q.text_de, '\s+', ' ', 'g'))) = src.fp
  and q.topic is null
  and q.profile_owner_id is null
  and q.submitted_by_user_id is null
  and (q.category is null or (q.category not like 'couple_%' and q.category not like 'impostor%'));

-- Report (still inside the transaction, so tag_ai_src exists).
select
  (select count(*) from tag_ai_src) as fragen_in_datei,
  (select count(distinct q.id) from public.questions q join tag_ai_src s
     on lower(btrim(regexp_replace(q.text_de, '\s+', ' ', 'g'))) = lower(btrim(regexp_replace(s.text_de, '\s+', ' ', 'g')))
   where q.topic = 'ai') as jetzt_ki_karte,
  (select count(*) from tag_ai_src s where not exists (
     select 1 from public.questions q
     where lower(btrim(regexp_replace(q.text_de, '\s+', ' ', 'g'))) = lower(btrim(regexp_replace(s.text_de, '\s+', ' ', 'g'))))) as nicht_gefunden;

commit;
