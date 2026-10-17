-- today_approval_m2_batch1_precheck.sql — READ-ONLY production precheck for
-- today_approval_m2_batch1.sql. Changes nothing: ONE single SELECT. Safe inside
-- `begin transaction read only; … rollback;`.
--
-- HOW TO RUN: paste the whole file into the Supabase SQL editor, run it, copy
-- the result back:  nr | check_name | status | detail
-- status: PASS / FAIL / INFO. Check 9 is the verdict: GO only if every check
-- 0–7 passes. Run it BEFORE M2 (expect GO, "to approve: 90" on a first run)
-- and AFTER M2 (expect GO, "to approve: 0", "already approved: 90").
--
-- Same 90 candidates, fingerprints and rules as today_approval_m2_batch1.sql
-- (the values block is identical — enforced by the local test). Optional
-- columns are read via to_jsonb(q), so the statement also runs before M1
-- (then check 0 fails). No question texts are returned.
with
cand(slot, nr, expected_id, fp, exp_type, exp_category, exp_tier, fp_en, fp_ar) as (
  values
    (1, 1, '51fc770d-a6f7-4238-949e-bc3d8ac4cfdb'::uuid, '3daefdf9b8c419b228005c2f28986b6d', 'hot_take', 'general', 'standard', '72ce6a354ae9f135bfe7f9607f66f5eb', '0da69952c90f4e9014849fdbfcdd892c'),
    (1, 2, '0fe5ea45-c1e5-45e0-8278-c96d199793af'::uuid, '23ff2b7832a8760363fc534dd50cbc08', 'hot_take', 'general', 'standard', '0c4472fc9e474825856633cfce7e6c64', '88eacc07e57935b993c7287f655bf9c3'),
    (1, 3, '043f792c-b424-4278-b888-7065ca1b83e8'::uuid, 'b5a14adca920d8e8f940a79193effc0b', 'hot_take', 'general', 'standard', 'a3e2f49b6d1e379e7308c16f33c15a37', '6a14fe4329a9da8d56c6a795861ff3a7'),
    (1, 4, '03d94c08-0864-4c9b-8a45-1f317cba5df6'::uuid, '1afddd1df7807efcf591073605afc66c', 'hot_take', 'general', 'standard', 'a359d4bf3201decabb13055d5ab71fcb', '3045b4c67def9d0887648c1b60616a5f'),
    (1, 5, '6a312a82-83f6-4bba-a2e0-a43a166de767'::uuid, '1413a69086bdd55876291b56d72c0d9e', 'hot_take', 'general', 'standard', '62d1277cd032a8a7afcdd5b850ecfbb1', '3ba5935a3cbdfa851fea52aaaca80587'),
    (1, 6, '182d6c1c-11bd-4995-953f-676317459839'::uuid, '658a73f71bb86f322d993edbf9368129', 'hot_take', 'general', 'standard', '579923329bbb2201aa7417f39cd7706f', '4e00cbfbacbf984e45db400891b61404'),
    (1, 7, 'e3fe2198-8c8a-495f-ba8b-1560c332c6ed'::uuid, 'aa58620f7e5c903b3f9d72b725154409', 'persuade', 'general', 'standard', '49ca390d493ef5f7c5411dd406a1296b', '1ddfdd120c24a6733c2ec1acef07ce78'),
    (1, 8, '71d9f15e-74b5-479e-b954-324329cc64fc'::uuid, 'b0faf3515bc58b6c02564c5f32b0b5a2', 'persuade', 'general', 'standard', 'cef0f046ed7a06f62e7659f58225b3c5', '443425d0ef55c8b46196025340d2b2c3'),
    (1, 9, '6594a6cb-69b1-4587-8297-da62624cc003'::uuid, '515728da51827a52a2b251411f9d6f06', 'persuade', 'general', 'standard', '8f194d6a7b2a8b0e4e159434252bb94d', 'd64ee1479d5d29b322d1c24de0a75470'),
    (1, 10, '4fd8fcbe-3090-4955-a79f-253ba51f1033'::uuid, '4104a7b46f7d2a3bb29c1e964e4e6520', 'dilemma', 'general', 'standard', '0ae92771bcbad752d7ebacc03728e072', '471c7eb87da3cf2928ef80c6e09f32bd'),
    (1, 11, '86924b48-5cf1-40c4-9d2b-44fafa8f9bc7'::uuid, '4d585a8edb4e7ccfe60172b3a3dde508', 'persuade', 'general', 'standard', '9fa0717734ce1193225da9ac91fd350d', '24a518a7bb57cfdfe849df364648ef72'),
    (1, 12, '5bb354a9-71e5-441d-86ae-aab67dba93b4'::uuid, 'cde33468255bc06fc619a26f0482d2d0', 'hot_take', 'general', 'standard', '3280b07c954c052022c911bbcab815f1', '7493b14c9bbde8e2685e14b1fb9f9c4a'),
    (1, 13, '94b7c83b-d31d-4ea4-addd-c6551247978d'::uuid, '3200e895027109eb390ab5e1933eac56', 'dilemma', 'general', 'standard', '68987facddc620e56ca4fa3592fa9853', '38a887e93a347fbd6d7240324de1280b'),
    (1, 14, '13cd2d7b-ecf8-4ced-8b31-df70c89318fa'::uuid, 'e5775493d90c398c252ef25616ea1b00', 'persuade', 'general', 'standard', '9d626226bae668fe3e8f6449466517e2', '5f32215f735efcee2d6443b0efdbd6a6'),
    (1, 15, 'b5d2ad12-8a3f-4d72-9cfe-131720806a1e'::uuid, '8ad6bb594c2c7a7aa851cf65e4aa53a0', 'persuade', 'general', 'standard', '84ef46bf376f0b6f5f37d96b1452ff27', 'c6367d5893d8959a943622620e2de922'),
    (1, 16, '80581a1d-ef0e-4114-a4f3-83ec9cee203d'::uuid, '8a1887b9a047a93f55f80508430fc459', 'persuade', 'general', 'standard', '4670bdeb7593bfc1560daee49fc7b30b', '1518605b49edc03cdff4c5d27a70b5e8'),
    (1, 17, '1a409001-4dd5-4121-9b2b-b094b724e959'::uuid, 'a29bbe2eca1a3b6c1e882409c7998ab1', 'persuade', 'general', 'standard', '31be6fee48f0950368b44f591051bb8b', '10a6e7df639f6150718220161bef5ac0'),
    (1, 18, '33dc5c89-c269-42ef-843c-963b08b588a6'::uuid, '26ca409e50d8391e79452368b8e6b07a', 'persuade', 'general', 'standard', '53e67f6fa88915ef76f8112823f2167d', '7591e78150eb7840baf7be4cffdb53cd'),
    (1, 19, '02433426-392a-418c-b304-135b3ba4c3a7'::uuid, 'e68d769ea2b827ba51a6e9ef487068ad', 'hot_take', 'general', 'standard', 'f3a214367bb3d6c35834c3a63e38793e', '320a35290029ee0b8bf9cb6f93bdfe1d'),
    (1, 20, '0a7193ed-b660-4fa7-bc68-bd3ad7e3ae7d'::uuid, '4a47657c0d88c2abcae764b3a5e0833b', 'dilemma', 'general', 'standard', 'acb32f48bb9c00ef061a73b574c1bb30', 'f17c2a69d6059bff9999dbc154f65f16'),
    (1, 21, '6fbf7492-1405-415e-822f-3043bcbc84ca'::uuid, 'a0fcb067a64c825da0409bd41beb2d8a', 'hot_take', 'general', 'standard', 'e1085f7fa082a06652efb113babed79f', '8bed1ce55c3d0cc1a249131b9f0eb606'),
    (1, 22, '7be306dc-b453-429d-b442-b9b6ed47bc36'::uuid, '6ec01415e8a84c3763d9e3d87af9827a', 'hot_take', 'general', 'standard', '7465888aaee95fd3d35052c468373984', '67d3d5433d93608747893c9cf3587dfe'),
    (1, 23, 'd35c6f74-6918-4ef6-bc38-abe221b9058a'::uuid, 'a190bf6e00fe592c48cd25c06c94097a', 'prediction', 'general', 'standard', '1523c7278b9437522cebf98ec79268ef', '40d010bd757f2e615d3601b5de5edfa3'),
    (1, 24, '8da28150-3807-4306-ac0e-86925982686b'::uuid, 'fee734e546bd5105115eccb3be60b7c3', 'prediction', 'general', 'standard', '87c8b4463b7f820b78d4b99dc14a4003', '83ab7dcb9a170435cfa9cfd48056b121'),
    (1, 25, null::uuid, '82de128819516f3b5c3b87b1c81c0035', 'dilemma', 'general', 'standard', '8e2bf96f0e6e506aea216259cce9b711', '5bf6df36eeb90fdfa7a8c0e2d2b31717'),
    (1, 26, null::uuid, 'be49be9b1a6e5aff0eaefb3135b9e083', 'dilemma', 'general', 'standard', '62eed5e95f1b2664af8b60710a43d03b', '9d71b31d55dc4cf823e0daddb7828cf3'),
    (1, 27, null::uuid, 'cefada70c56d2f5e587b68d7fb8262ff', 'dilemma', 'general', 'standard', '1880f8990b4e8cf61f962193c544ddcf', 'c4a98c88f7ab483850aeef9a2ecc76eb'),
    (1, 28, '55ebcec3-ffe4-4edb-8a6a-babb1573167c'::uuid, '18a37881e7d10e660749a97e6bf31a9c', 'judgment', 'general', 'standard', 'a088dbc3597a7ed736f848eb3d95dcc1', '1eae871941475c813769fb28099c6ada'),
    (1, 29, 'b2f8488a-5ea7-4da8-984b-887f56895189'::uuid, '9913483d5c27ae763e005878608f1757', 'prediction', 'general', 'standard', 'a8b366355148e9c13805b997e50d33f1', '995f1f7602c73be69a86d5eecff75c4e'),
    (1, 30, '6636cc2a-643c-4d0c-ad06-98cabdb1adb4'::uuid, '564b382168c114c6e1a381031986c1dd', 'prediction', 'general', 'standard', '4cb81a21987e452844e43e0123de53e8', 'bfb0f47289f130f25a8ef61406353126'),
    (2, 1, '81674f82-8103-487e-8078-fa4038998b28'::uuid, 'e15338eb3a55091a9dc45bcb4f15ca22', 'superlative', 'general', 'standard', '259945c38f5ff279f0443d585e0e5970', 'fde0c112681f1866f312f3a1418eab3d'),
    (2, 2, null::uuid, '2ee6f54497bb76aab911833db7c67d89', 'hypothetical', 'general', 'standard', 'fc362484532b2b88f80e201ba1d531cc', '5e5a9baaf5115d9bfa3aedce98436a96'),
    (2, 3, 'dba94b84-bc91-4778-ae35-39c6af928de0'::uuid, '300fc78688604f11419ffae4a7825bf5', 'superlative', 'general', 'standard', '9f781200ba4378abcb4daee955a47bcb', 'ecf0c2f4ebe28d1cb9f10a012e39805a'),
    (2, 4, 'f46a3349-363c-4d0d-a99f-e6641d8f19b9'::uuid, 'bd50b36fc87278c19e539a5605c89fc1', 'superlative', 'general', 'standard', 'b9186795c8c142626c60c72ad2e63e98', 'b757821074c0cc71db861dcf4cdf5986'),
    (2, 5, null::uuid, '902ae425ceb60e4e7b1886dab91f1649', 'hypothetical', 'general', 'standard', 'df084808ecb1ebc24eec0aceef41e267', 'cf9efaaee1c93ec0c4ac280e6a4ff86e'),
    (2, 6, '7a44d3f9-3273-47d4-888c-8a310886fade'::uuid, '522515b8bd64039b842585e005c72a35', 'superlative', 'general', 'standard', '3fde2da1effd43bfe8df7ac9f66938a6', '31e16e0b6ba7227624f5fd6c274b6e17'),
    (2, 7, 'fc8cfed6-5721-4257-bb2a-b9a37418aed9'::uuid, 'ce5027ddc7c5774fbd4fa84f61fad101', 'superlative', 'general', 'standard', '0783d1a18a3a84c991d9cfc682311e84', 'acc7ee8834f751b473456cd21b1e149f'),
    (2, 8, 'dc99b0dc-1649-46c8-a6f1-8aedde24db59'::uuid, 'a9f2b6437b2732d50d8dc90907c72945', 'superlative', 'general', 'standard', '2ed32e33bc87d50534b98e9f562c2f9d', 'caad737d9c86ef01f1333f00d564fcd5'),
    (2, 9, 'e3bc7a9a-6c1b-4ed1-ab69-3516846fb778'::uuid, '382caf18f647456653fda1cfdb89971f', 'superlative', 'general', 'standard', 'c7eaa185278d404dd71fc3b1835c91cb', '8bbe0905d4edb91a016f668c8a3c8b1f'),
    (2, 10, null::uuid, 'c5dbe27f1b199175322865937427f899', 'hypothetical', 'general', 'standard', 'd815df2bf7253b9be1de00a016058de3', '8d2ab6aaef11de7cda11b3585c64d344'),
    (2, 11, 'd28223a0-41ff-4bf9-8dcf-961c4901aed8'::uuid, 'f9c8316b608f56aa973c7c84397fc751', 'superlative', 'general', 'standard', '4acc7b28473f6e08eb41d24658c76e3b', '83a9cb1a66bd4c7000d75b8e80ccd64e'),
    (2, 12, 'c1158022-8bdf-45ce-b47b-db49fe48dd99'::uuid, 'ccf973d24063a2a485ecea7585397c5b', 'superlative', 'general', 'standard', '09e7274627619984c76078edc96cdeeb', '09facd201ea4d24407720dc5b48eed25'),
    (2, 13, null::uuid, 'eeb68b1ff372feb1e16b29c2ee7b0d14', 'hypothetical', 'general', 'standard', '7a0aaf69b835b55122e152c3494257b1', 'b8ded73355eb9ade434b9fba3c0ba9da'),
    (2, 14, null::uuid, 'b08f2537d983adbab3e00f32ec8304b5', 'hypothetical', 'general', 'standard', '19cdc15043c6a74f53af5218593ec92f', '9c45a2efa50dbd2f78759c7100259512'),
    (2, 15, '71af1163-fe03-4f82-adbc-49a737c9b1bb'::uuid, 'db0defa63e889d970ab05b0ebe8b99a0', 'superlative', 'general', 'standard', 'cd357b928b7dc07be05ec565a6205d6b', 'e7cdfecab003768f75f53a2f6eaee710'),
    (2, 16, null::uuid, 'e8a3a444f87d7801e69a6316a2e2b671', 'hypothetical', 'general', 'standard', '169a3185a2970697dcdf88b0e14c8c57', 'f05b9d47dbcf4eee018d2f7aeaefae18'),
    (2, 17, null::uuid, 'd03c27b6c52f3758dbaf2b450f2932f7', 'hypothetical', 'general', 'standard', 'a5f6fc310b301e5efb3501344ba1229b', '84d0c949ad492da3115fd05e7c7cc40a'),
    (2, 18, '2ef86993-df59-493d-a91c-8f3d4990e274'::uuid, 'f0abf98172173902ae24b46354874711', 'superlative', 'general', 'standard', 'a4c66ea2e2d727428fa4cd23d1f7955b', '85182ed065108424fa6737fe55683466'),
    (2, 19, '68146dff-5440-4f3d-b68c-bb104be17bf0'::uuid, 'cc66e9e938f851758e2bed897cf07f1c', 'hypothetical', 'general', 'standard', '7d1d61735514eb9a864ab48ba38dad32', '87c15da0586faece451a1f13938148dc'),
    (2, 20, '7ba9df01-f5a0-445e-8abc-480bb0571e0d'::uuid, 'de3b8c49778086fd333d3875178836a9', 'perspective', 'general', 'standard', 'fdb5e3de0266d43f8e025af7f5b904e4', '080b188a7f8a76fa0966c95c0acaca0d'),
    (2, 21, '2dbdb9e8-dd44-419a-bda5-3482844a8e18'::uuid, '8d856f62f43bf5465e48111ca1c3515c', 'perspective', 'general', 'standard', '7d15011efabf81b855506823228d0ccc', 'c538e45c2390f29af9912ca641978b04'),
    (2, 22, null::uuid, '38536574c6fde476bdc408c26e318d16', 'hypothetical', 'general', 'standard', '57eb479ad24a4bdbc167d566cf7fe8e3', '42c1bba8908c003f3f3eb684afb7c71a'),
    (2, 23, '9d1c1e0a-df83-48d2-8cbb-db05ab75a0fc'::uuid, '79a0cc0d19aad57f6d30e58a671d6ce7', 'perspective', 'general', 'standard', 'ce441e2d19d2ece61da55111e3752220', '9eb4fbde5271178c9070c753d058d535'),
    (2, 24, '504efb4b-95e3-4506-a94d-f648dd7d0d7c'::uuid, 'bd09dd5b1b07e3e56f6942960fa025b0', 'perspective', 'general', 'standard', 'dabf8b9c0d090d9e0695ec80921c003f', '5bd45d3ef19ef4536c5374622b229f4d'),
    (2, 25, null::uuid, '6788658836b8a2f592bcff087e401e2d', 'hypothetical', 'general', 'standard', 'ce9839978077e3277df03a5a73108856', '64d5a09841250c4541d2e016e23ea223'),
    (2, 26, null::uuid, '326bb0bcb9ff1ade14dabcc1fd52cc88', 'hypothetical', 'general', 'standard', 'd6b8b4d6828e597bc29cacaff24506bb', '9d5f2de939df97ef522769330b6c8466'),
    (2, 27, null::uuid, '7ff7e065d6b7971497d36673f4ef10e7', 'hypothetical', 'general', 'standard', 'fa7032d2d42699149fa0b03f42f3d082', '0768312d0a9b4034e99a22c9898e4e27'),
    (2, 28, null::uuid, '4dfcba711fee5b522d7e25814597c420', 'hypothetical', 'general', 'standard', '6b6002aaaca745a8ae582a85a54fc392', '4e56d791d7ce866ff395fcb6cdf37024'),
    (2, 29, '20df0190-adbb-4ad8-b66c-d0aa2ee2fe73'::uuid, '34c3a55e6e80fbb243126704347709f2', 'perspective', 'general', 'standard', '6fa8bc461c09f35ec95a637a0cbe1750', 'fc265c12890e2872f077df8c914a8607'),
    (2, 30, null::uuid, 'c9660f075feacd2f477241a75affa8d2', 'hypothetical', 'general', 'standard', 'ecb7a31e5c9ad4a5bf5e8aa592ceceb1', 'a4f89b40b8d9d8e9d73e74f8c2d4c03f'),
    (3, 1, '8f2facd7-c600-410c-a989-f0cfd0792197'::uuid, '29434313ae1c087b49986eb6061b3b33', 'memory', 'general', 'standard', '8e2c4c4498619c37d66c2b6bc996c0be', '87b90c432f0f604ee1c5465994ba4260'),
    (3, 2, '1c417a99-c1bb-475f-9a9e-f34cb8406677'::uuid, 'a7146fc49158ea13cd631dbbd36b6651', 'memory', 'general', 'standard', '8f383fa8bc8c3a0cd213eb434d16fdda', '5b69c8c56a3de1193ecc165810dce324'),
    (3, 3, '21ebef82-4aee-4b1c-82b6-a3151ff34c59'::uuid, '7bb0bbc048e1245c0fba27675884000e', 'memory', 'general', 'standard', '6419c486e2d182412a0728676b413f56', 'ada278bf7cbea705c784a462241879ca'),
    (3, 4, 'aede6b73-0cc6-49d4-9731-2b08210e693e'::uuid, 'a14dd8f1ac146c42ee0c917efbb558f6', 'memory', 'general', 'standard', '5d8ca2a99e051650aa6425131fbf1642', '89a6a7ae54a5f4c541fb97e8917539ab'),
    (3, 5, '2616f870-f349-4e28-b098-f283f4170a9f'::uuid, '6f6e8100689b5bf251c02cd08c3562d3', 'memory', 'general', 'standard', '58de444fd02c9fc04c6d1aafe2398459', 'a299c658e4b43188931f8dae3e3f3bc4'),
    (3, 6, null::uuid, '4c485eaa3d2705ae7a3d103a3b679fff', 'confession', 'general', 'standard', '02d39e7ae9503c8267d179217beedd0a', 'b8487a501dc157ae486bc5ea01a4fabe'),
    (3, 7, '6953341b-da94-40cf-aafe-e58c134331c5'::uuid, '863c7361df2f88a7dba6a6d8cd358e5d', 'memory', 'general', 'standard', '2407074aa7a483093c898451904ad722', '5c0e818363a1d0a535a914d64ed8de41'),
    (3, 8, '3860313a-69e7-43f6-8974-a46fc95fe0bd'::uuid, '5f2bf41a32f1f1ce9d92b2d471f62239', 'memory', 'general', 'standard', '9dfc19b191278582718b41cbd2fc81ed', 'b314ec793f2bb89f088c3fe79d3eb35a'),
    (3, 9, 'd77a6844-afab-4bd0-89bf-77d6859c489e'::uuid, '42f09a73726bec4f70b3d3e8be28b472', 'memory', 'general', 'standard', 'd7deabaa5cbd742cb0f31fdf1f5eb094', '0f461b3a5a4eafdfca3c9b1d7f319afb'),
    (3, 10, 'a89cf464-c3a4-4fef-9e32-346bebebf9ed'::uuid, '6099272c324fa2098af3ec8ad81ff95d', 'memory', 'general', 'standard', '902b99df6b844e2ef9b307eb2a454115', '3edd069cea2b689dd5f59d7d38fa1e89'),
    (3, 11, 'fc93e7e5-5641-4b49-a029-040a21bdcc6d'::uuid, 'd919b04adda01c7d0d37c290d721a1fb', 'memory', 'general', 'standard', '0e4529631dc7187b1e269f9ded999be3', '26c30c2c250067892827c2580b348b11'),
    (3, 12, '0b58d219-7b97-4e6b-94fd-1d6a67f01f27'::uuid, '4b97b99bc0bf4246649ce81703943786', 'memory', 'general', 'standard', '39c7a140e8074bdbe8b5541389e90de9', '271bf390b01dea489f09bf50a77fcfc9'),
    (3, 13, '67dc3bfe-31c7-4895-aa9c-2bd98fe3843a'::uuid, 'eff14bdf8ec36bccd12a5d4eb52d0d05', 'memory', 'general', 'standard', 'c762812389f0182596f77a7e1caa57c1', '22c63d09ab4eaa3807d13e9b8b03e97c'),
    (3, 14, 'da06618f-19ae-448c-9f9f-ceacc220f9a9'::uuid, 'b174baa606d08a45e67c747789bb1bf3', 'memory', 'general', 'standard', '7742efdf2ca15e481d9510282f952e95', '6e2f7c1b408197c8878ae97eb25e9064'),
    (3, 15, '4c924c7e-0f13-4f1c-bc3c-b0613ba6106e'::uuid, '2de7dc8cf632d8f3e4b816bc85009209', 'memory', 'general', 'standard', '02c26d70be4e7968cbdd013353c86e92', 'bf01d10eab6f76bdc005f218951a85c0'),
    (3, 16, 'cc3ec4b0-f5c2-4805-bc3c-af60d25c61af'::uuid, '783a41c72e3c2e14c1b0dac907c357b6', 'memory', 'general', 'standard', '62fae4ab0904c00fae9b2a08b7d6c263', '25703774490c90552d0676138856de80'),
    (3, 17, null::uuid, 'cf23ff74df2bd409bcdc9a1b82679119', 'confession', 'general', 'standard', '6f57d87747828e454092fda14630d912', '377c1eb4e82e59565b250610272f51b3'),
    (3, 18, 'b59b462a-d6fb-43b0-bff2-aaa72b6ddef2'::uuid, '010bbfef3fc4be861eb72a43c507a7d5', 'confession', 'general', 'standard', 'a46da13f2a1a56ec9aff6a11033f8f99', '46f91ffdcc82cf244dc07ecbc1bb1212'),
    (3, 19, null::uuid, 'b124ca43e8d2f622d97056380889441b', 'confession', 'general', 'standard', 'f72b9e924a8256dc8e29113196f127e0', 'f545d0907ddea7f19c4880523399031b'),
    (3, 20, null::uuid, '0099cce2532b50fd128e973dfa5ecd4d', 'confession', 'general', 'standard', '71d8db6f18ab157d722c84584c846d3e', 'c69ddfd9ae50e100573bcb0fd0640f89'),
    (3, 21, null::uuid, 'a4f944353f42b14140d58e1d3ff5138b', 'confession', 'general', 'standard', '4e0747bfa062c85e452980d8711a902b', '3826bdeb95cd2a1f684f8661f7631788'),
    (3, 22, null::uuid, '1ff39b88ba874bb2d5c81f9925df31a3', 'confession', 'general', 'standard', '48b11517cdb7f1f8001aecf0e8d9b12f', '2fd8644dae4be3903b289a66822fb561'),
    (3, 23, '513aadb4-e4e7-4a50-aafb-67f630debfe0'::uuid, '4a0b249a527be3eb4fdd9237822ed535', 'confession', 'general', 'standard', '3a98aaa89b1cc39b6614b6156f1c873d', '4e291cf82df17fff08f634e003b41057'),
    (3, 24, null::uuid, 'bb2d885014a9dcfc1e242b535788eaeb', 'confession', 'general', 'standard', '30e47443e6490708321c02e31df7fc27', '58ebf32af2941bde2ade122ecbe28c63'),
    (3, 25, null::uuid, '4631c1f18be108d4a8d39926973c5c05', 'confession', 'general', 'standard', 'cd43560f38b0030eb078b7b4ba4b5627', 'a4227abc2c1ec4fc5dd72945ef746a1e'),
    (3, 26, null::uuid, 'd8c805b1784e88880fa87c1063e58870', 'memory', 'general', 'standard', '7b9d168bfae1c8d72fa955e76c32c1aa', 'e8fe54955f9fceba91161261c71294c5'),
    (3, 27, null::uuid, 'f12ba779bf97e59875f98c71274f0bc5', 'confession', 'general', 'standard', 'ae710d535e2a26f31586b1eb209e2ba5', 'ce4839483664d1d1d0ec1e92baa340b1'),
    (3, 28, null::uuid, '38a5a12967cc305bc4006200c267299b', 'confession', 'general', 'standard', 'b25c61b081867ca23e1754738c8da42a', '0bd9eb909a72bddcb7398e1c8dbea1b2'),
    (3, 29, null::uuid, '0f856868f94949819b0d7f8739dc0422', 'confession', 'general', 'standard', '5f46566630faac3b526e880a45eead51', '4a78b82c0f95030d218056e5660fcedd'),
    (3, 30, null::uuid, '7133151f07d7617299610230fce5e580', 'confession', 'general', 'standard', 'e32a3e0df48f19832b458a6dd2effca0', '0a78661c1fe7fac2db415371690a8519')
),
slot_types(slot, qtype) as (values (1, 'hot_take'), (1, 'judgment'), (1, 'dilemma'), (1, 'persuade'), (1, 'prediction'), (2, 'hypothetical'), (2, 'superlative'), (2, 'perspective'), (3, 'confession'), (3, 'memory')),
live as (
  select q.id, to_jsonb(q) as j, md5(lower(btrim(regexp_replace(q.text_de, '\s+', ' ', 'g')))) as fp
  from public.questions q
),
hits as (
  select c.slot, c.nr, count(l.id)::int as n, (array_agg(l.id order by l.id))[1] as one_id,
         string_agg(l.id::text, ',' order by l.id) as ids
  from cand c left join live l on l.fp = c.fp
  group by c.slot, c.nr
),
res as (
  select c.*, h.n, h.ids, case when h.n = 1 then h.one_id end as live_id, l.j
  from cand c
  join hits h on h.slot = c.slot and h.nr = c.nr
  left join live l on l.id = h.one_id and h.n = 1
),
chk as (
  select r.slot, r.nr, r.n, r.live_id, r.j,
    (r.n = 1 and (r.expected_id is null or r.live_id = r.expected_id)) as resolved,
    case when r.n = 0 then 'NOT FOUND' when r.n > 1 then 'AMBIGUOUS (' || r.n || ': ' || r.ids || ')'
         when r.expected_id is not null and r.live_id <> r.expected_id then 'ID DIFFERS (expected ' || r.expected_id || ')' end as res_problem,
    concat_ws(', ',
      case when r.j->>'question_type' is distinct from r.exp_type then 'question_type=' || coalesce(r.j->>'question_type', 'NULL') end,
      case when not exists (select 1 from slot_types st where st.slot = r.slot and st.qtype = r.j->>'question_type') then 'type not in slot ' || r.slot end,
      case when r.j->>'category' is distinct from r.exp_category then 'category=' || coalesce(r.j->>'category', 'NULL') end,
      case when r.j->>'tier' is distinct from r.exp_tier then 'tier=' || coalesce(r.j->>'tier', 'NULL') end) as type_problem,
    case when r.j->>'is_active' is distinct from 'true' then 'inactive' end as active_problem,
    concat_ws(', ',
      case when r.j->>'tier' = 'adult' then 'adult' end,
      case when r.j->>'category' like 'couple_%' or r.j->>'category' like 'impostor%' then 'couple/impostor' end,
      case when r.j->>'category' in ('profile', 'community', 'debate') then 'category ' || (r.j->>'category') end,
      case when r.j->>'profile_owner_id' is not null then 'profile_owner_id' end,
      case when r.j->>'submitted_by_user_id' is not null then 'submitted_by_user_id' end) as a2_problem,
    concat_ws(', ',
      case when coalesce(btrim(r.j->>'text_en'), '') = '' then 'EN missing'
           when md5(lower(btrim(regexp_replace(r.j->>'text_en', '\s+', ' ', 'g')))) <> r.fp_en then 'EN differs' end,
      case when coalesce(btrim(r.j->>'text_ar'), '') = '' then 'AR missing'
           when md5(lower(btrim(regexp_replace(r.j->>'text_ar', '\s+', ' ', 'g')))) <> r.fp_ar then 'AR differs' end) as lang_problem,
    r.j->>'today_status' as status
  from res r
),
m1 as (
  select (select count(*) from pg_attribute where attrelid = 'public.questions'::regclass and not attisdropped
            and attname in ('today_status', 'today_reviewed_at', 'today_reviewed_by', 'today_review_note')) as cols,
         exists (select 1 from pg_constraint where conrelid = 'public.questions'::regclass and conname = 'questions_today_status_check') as con,
         exists (select 1 from pg_trigger where tgrelid = 'public.questions'::regclass and tgname = 'questions_today_status_guard'
                   and not tgisinternal and tgenabled::text <> 'D') as trg
),
lst as (
  select
    string_agg(case when res_problem is not null then format('S%s/%s %s', slot, nr, res_problem) end, '; ' order by slot, nr) as res_list,
    string_agg(case when resolved and type_problem <> '' then format('S%s/%s %s', slot, nr, type_problem) end, '; ' order by slot, nr) as type_list,
    string_agg(case when resolved and active_problem is not null then format('S%s/%s', slot, nr) end, ', ' order by slot, nr) as active_list,
    string_agg(case when resolved and a2_problem <> '' then format('S%s/%s %s', slot, nr, a2_problem) end, '; ' order by slot, nr) as a2_list,
    string_agg(case when resolved and lang_problem <> '' then format('S%s/%s %s', slot, nr, lang_problem) end, '; ' order by slot, nr) as lang_list,
    string_agg(case when resolved and status is distinct from 'unreviewed' and status is distinct from 'approved'
                    then format('S%s/%s %s', slot, nr, coalesce(status, 'NULL')) end, '; ' order by slot, nr) as status_list,
    count(*) filter (where resolved and status = 'unreviewed') as n_unrev,
    count(*) filter (where resolved and status = 'approved') as n_appr,
    count(distinct live_id) filter (where resolved) as n_distinct_live,
    count(*) filter (where resolved) as n_resolved,
    string_agg(distinct format('slot %s: %s', slot, (select count(*) from chk c2 where c2.slot = chk.slot and c2.resolved and c2.status = 'unreviewed')), ', ') as unrev_by_slot
  from chk
),
setc as (
  select count(*) as n, count(distinct fp) as nfp, count(distinct (slot, nr)) as npos,
         string_agg(distinct format('slot %s: %s', slot, (select count(*) from cand c2 where c2.slot = cand.slot)), ', ') as by_slot,
         bool_and(slot in (1, 2, 3)) and (select bool_and(k = 30) from (select count(*) as k from cand group by slot) g)
           and (select count(distinct slot) from cand) = 3 as slots_ok
  from cand
),
cap as (
  select string_agg(format('slot %s: %s', s.slot, s.n), ', ' order by s.slot) as list
  from (
    select st.slot, count(distinct l.id) as n
    from (select distinct slot from slot_types) st
    left join live l on l.j->>'today_status' = 'approved' and l.j->>'is_active' = 'true'
      and exists (select 1 from slot_types t where t.slot = st.slot and t.qtype = l.j->>'question_type')
      and l.j->>'tier' is distinct from 'adult'
      and (l.j->>'category' is null or (l.j->>'category' not like 'couple_%' and l.j->>'category' not like 'impostor%'
                                        and l.j->>'category' not in ('profile', 'community', 'debate')))
      and l.j->>'profile_owner_id' is null and l.j->>'submitted_by_user_id' is null
    group by st.slot
  ) s
),
checks(nr, check_name, status, detail) as (
  select 0, 'M1 present', case when m1.cols = 4 and m1.con and m1.trg then 'PASS' else 'FAIL' end,
         format('today_* columns=%s/4, check constraint=%s, guard trigger enabled=%s', m1.cols, m1.con, m1.trg) from m1
  union all
  select 1, 'candidate set', case when s.n = 90 and s.nfp = 90 and s.npos = 90 and s.slots_ok then 'PASS' else 'FAIL' end,
         format('%s candidates, %s distinct fingerprints, %s distinct positions; %s', s.n, s.nfp, s.npos, s.by_slot) from setc s
  union all
  select 2, 'unique live resolution',
         case when l.res_list is null and l.n_resolved = 90 and l.n_distinct_live = 90 then 'PASS' else 'FAIL' end,
         coalesce(l.res_list, format('%s/90 resolved to exactly one row, %s distinct live rows, known IDs (61) match', l.n_resolved, l.n_distinct_live)) from lst l
  union all
  select 3, 'type / category / tier', case when l.type_list is null then 'PASS' else 'FAIL' end,
         coalesce(l.type_list, 'question_type, slot group, category and tier as reviewed') from lst l
  union all
  select 4, 'active', case when l.active_list is null then 'PASS' else 'FAIL' end,
         coalesce('inactive: ' || l.active_list, 'all resolved candidates active') from lst l
  union all
  select 5, 'Block 2A exclusions', case when l.a2_list is null then 'PASS' else 'FAIL' end,
         coalesce(l.a2_list, 'no adult, couple/impostor, profile/community/debate, profile_owner_id, submitted_by_user_id') from lst l
  union all
  select 6, 'language versions', case when l.lang_list is null then 'PASS' else 'FAIL' end,
         coalesce(l.lang_list, 'EN and AR present and identical to the reviewed versions (DE via fingerprint)') from lst l
  union all
  select 7, 'today_status', case when l.status_list is null then 'PASS' else 'FAIL' end,
         coalesce('blocked (rejected/unexpected): ' || l.status_list,
                  format('to approve (unreviewed): %s [%s]; already approved (left unchanged): %s', l.n_unrev, l.unrev_by_slot, l.n_appr)) from lst l
  union all
  select 8, 'approved + Today-capable now', 'INFO', coalesce(c.list, 'none') || ' (whole table, before this run)' from cap c
)
select nr, check_name, status, detail from checks
union all
select 9, 'VERDICT',
       case when bool_and(status <> 'FAIL') then 'PASS' else 'FAIL' end,
       case when bool_and(status <> 'FAIL') then 'GO — today_approval_m2_batch1.sql may run'
            else 'NO-GO — fix the FAIL rows first; M2 would abort without changes' end
from checks
order by nr;
