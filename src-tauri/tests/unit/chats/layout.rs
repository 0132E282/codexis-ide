use super::*;

fn tile(column: i64, row: i64, column_span: i64, row_span: i64) -> GridTile {
    GridTile {
        column,
        row,
        column_span,
        row_span,
    }
}

// * An empty conversation is reused, so each one gets a turn before the next is made.
fn make_conversation(store: &mut ChatStore, workspace: &str) -> i64 {
    let id = store.new_conversation(workspace).unwrap();

    store
        .save_turn(workspace, id, &turn(&format!("t{id}"), "x"))
        .unwrap();
    id
}

// * What the split keeps: the titles are read from the conversations, so they are left out of the comparison.
fn saved_split(store: &ChatStore) -> Vec<(String, i64, GridTile)> {
    store
        .grid()
        .unwrap()
        .into_iter()
        .map(|member| (member.workspace, member.conversation, member.tile))
        .collect()
}

#[test]
fn split_screen_keeps_chats_tiles_and_order_across_projects() {
    let (dir, mut store) = store();
    let member = |workspace: &str, conversation: i64, tile: GridTile| GridMember {
        workspace: workspace.into(),
        conversation,
        title: String::new(),
        tile,
    };
    let a1 = make_conversation(&mut store, "/a");
    let b1 = make_conversation(&mut store, "/b");
    let a2 = make_conversation(&mut store, "/a");
    let c1 = make_conversation(&mut store, "/c");
    let a3 = make_conversation(&mut store, "/a");

    // * One half and two quarters, sent out of reading order: read back in reading order.
    let half_and_quarters = vec![
        member("/a", a2, tile(3, 1, 3, 1)),
        member("/a", a1, tile(0, 0, 3, 2)),
        member("/b", b1, tile(3, 0, 3, 1)),
    ];
    store.save_grid(&half_and_quarters).unwrap();

    let expected = vec![
        ("/a".to_string(), a1, tile(0, 0, 3, 2)),
        ("/b".to_string(), b1, tile(3, 0, 3, 1)),
        ("/a".to_string(), a2, tile(3, 1, 3, 1)),
    ];
    assert_eq!(saved_split(&store), expected);

    drop(store);
    let mut store = ChatStore::open(dir.path().join("rynox.db"));
    assert_eq!(saved_split(&store), expected);
    assert!(store
        .grid()
        .unwrap()
        .iter()
        .all(|member| !member.title.is_empty()));

    // * Rows and 2 × 2 are kept as they were laid out.
    let quad = vec![
        member("/a", a1, tile(0, 0, 3, 1)),
        member("/b", b1, tile(3, 0, 3, 1)),
        member("/a", a2, tile(0, 1, 3, 1)),
        member("/c", c1, tile(3, 1, 3, 1)),
    ];
    store.save_grid(&quad).unwrap();
    assert_eq!(saved_split(&store).len(), 4);

    // * A deleted chat leaves a hole: the rest are laid out evenly again (three columns), nothing is written.
    store.delete_conversation("/a", a2).unwrap();
    assert_eq!(
        saved_split(&store),
        vec![
            ("/a".to_string(), a1, tile(0, 0, 2, 2)),
            ("/b".to_string(), b1, tile(2, 0, 2, 2)),
            ("/c".to_string(), c1, tile(4, 0, 2, 2)),
        ]
    );

    // * Refused: a fifth chat, a gap, an overlap, a repeated chat and a chat under another project's name.
    let invalid = [
        vec![
            member("/a", a1, tile(0, 0, 3, 1)),
            member("/b", b1, tile(3, 0, 3, 1)),
            member("/a", a3, tile(0, 1, 2, 1)),
            member("/c", c1, tile(2, 1, 2, 1)),
            member("/a", a2, tile(4, 1, 2, 1)),
        ],
        vec![member("/a", a1, tile(0, 0, 3, 2))],
        vec![
            member("/a", a1, tile(0, 0, 4, 2)),
            member("/b", b1, tile(3, 0, 3, 2)),
        ],
        vec![
            member("/a", a1, tile(0, 0, 3, 2)),
            member("/a", a1, tile(3, 0, 3, 2)),
        ],
        vec![
            member("/a", a1, tile(0, 0, 3, 2)),
            member("/b", a3, tile(3, 0, 3, 2)),
        ],
    ];
    for members in invalid {
        assert_eq!(store.save_grid(&members), Err(ChatError::Invalid));
    }

    store.save_grid(&[]).unwrap();
    assert_eq!(saved_split(&store), Vec::new());
}

#[test]
fn chat_groups_of_older_versions_become_the_split_of_the_last_group_without_a_write() {
    let (_dir, mut store) = store();
    let a1 = make_conversation(&mut store, "/a");
    let a2 = make_conversation(&mut store, "/a");
    let b1 = make_conversation(&mut store, "/b");
    let b2 = make_conversation(&mut store, "/b");
    let c1 = make_conversation(&mut store, "/c");
    let c2 = make_conversation(&mut store, "/c");
    let d1 = make_conversation(&mut store, "/d");

    // * Rows as older versions wrote them: groups from 1 up, positions 0, 1, 2…
    for (group, position, workspace, conversation) in [
        (1, 0, "/a", a1),
        (1, 1, "/a", a2),
        (2, 2, "/b", b1),
        (2, 3, "/b", b2),
        (2, 4, "/c", c1),
        (2, 5, "/c", c2),
        (2, 6, "/d", d1),
    ] {
        store
            .connection
            .execute(
                "INSERT INTO chat_grid_members (grp, position, workspace, conversation) VALUES (?1, ?2, ?3, ?4)",
                params![group, position, workspace, conversation],
            )
            .unwrap();
    }

    // * The last group was the target at start-up; its first four chats, 2 × 2.
    assert_eq!(
        saved_split(&store),
        vec![
            ("/b".to_string(), b1, tile(0, 0, 3, 1)),
            ("/b".to_string(), b2, tile(3, 0, 3, 1)),
            ("/c".to_string(), c1, tile(0, 1, 3, 1)),
            ("/c".to_string(), c2, tile(3, 1, 3, 1)),
        ]
    );

    let count = |store: &ChatStore| -> i64 {
        store
            .connection
            .query_row("SELECT COUNT(*) FROM chat_grid_members", [], |row| {
                row.get(0)
            })
            .unwrap()
    };
    // * Reading wrote nothing: every old row is still there.
    assert_eq!(count(&store), 7);

    // * The person changes the split: only then are the rows rewritten.
    store
        .save_grid(&[
            GridMember {
                workspace: "/a".into(),
                conversation: a1,
                title: String::new(),
                tile: tile(0, 0, 6, 1),
            },
            GridMember {
                workspace: "/d".into(),
                conversation: d1,
                title: String::new(),
                tile: tile(0, 1, 6, 1),
            },
        ])
        .unwrap();
    assert_eq!(count(&store), 2);
    assert_eq!(
        saved_split(&store),
        vec![
            ("/a".to_string(), a1, tile(0, 0, 6, 1)),
            ("/d".to_string(), d1, tile(0, 1, 6, 1)),
        ]
    );
}

#[test]
fn split_rows_decode_their_tiles_and_fall_back_to_an_even_layout() {
    let row = |group: i64, position: i64, conversation: i64| GridRow {
        group,
        position,
        workspace: "/a".into(),
        conversation,
        title: String::new(),
    };
    let tiles = |members: Vec<GridMember>| -> Vec<GridTile> {
        members.into_iter().map(|member| member.tile).collect()
    };

    assert_eq!(split_from_rows(&[]), Vec::new());
    // * A single legacy pick waiting for a second chat stays a single chat.
    assert_eq!(tiles(split_from_rows(&[row(3, 0, 1)])), even_tiles(1));
    // * Every tile survives its position.
    for count in 1..=4 {
        for each in even_tiles(count) {
            assert_eq!(GridTile::decode(each.encode()), each);
        }
    }
    // * A position that is no tile (a hand-edited row) is laid out evenly instead.
    assert_eq!(
        tiles(split_from_rows(&[row(0, 7, 1), row(0, 999, 2)])),
        even_tiles(2)
    );
    assert!(is_full_layout(&even_tiles(3)));
    assert!(!is_full_layout(&[tile(0, 0, 6, 3)]));
}

#[test]
fn context_of_a_turn_is_saved_loaded_and_validated() {
    let (_dir, mut store) = store();
    let c = store.load("/a", None).unwrap().conversation;
    let mut with_context = turn("t1", "một");

    with_context.context = Some(r#"{"used":1200,"window":200000,"percent":0.6}"#.into());
    store.save_turn("/a", c, &with_context).unwrap();
    store.save_turn("/a", c, &turn("t2", "hai")).unwrap();

    let turns = store.load("/a", Some(c)).unwrap().turns;

    assert_eq!(turns[0].context, with_context.context);
    assert_eq!(turns[1].context, None);

    with_context.context = Some("{not json".into());
    assert_eq!(
        store.save_turn("/a", c, &with_context),
        Err(ChatError::Rejected("validation.bad_steps"))
    );
}

#[test]
fn session_ids_lists_every_saved_session() {
    let (_dir, mut store) = store();
    let a = store.load("/a", None).unwrap().conversation;
    let b = store.load("/b", None).unwrap().conversation;

    store.save_session("/a", a, "claude", "sess-1").unwrap();
    store.save_session("/b", b, "codex", "sess-2").unwrap();

    let ids = store.session_ids().unwrap();

    assert_eq!(ids.len(), 2);
    assert!(ids.contains("sess-1"));
    assert!(ids.contains("sess-2"));
}

#[test]
fn prompts_containing_finds_matching_prompts_of_every_workspace() {
    let (_dir, mut store) = store();
    let a = store.load("/a", None).unwrap().conversation;
    let b = store.load("/b", None).unwrap().conversation;
    let mut pasted = turn("t1", "một");
    pasted.prompt = "xem ảnh\n@/cache/attachments/abc-image.png".into();
    let mut other = turn("t2", "hai");
    other.prompt = "@/cache/attachments/def-shot.png".into();

    store.save_turn("/a", a, &pasted).unwrap();
    store.save_turn("/b", b, &other).unwrap();
    store.save_turn("/b", b, &turn("t3", "ba")).unwrap();

    let mut prompts = store.prompts_containing("/cache/attachments").unwrap();
    prompts.sort();

    assert_eq!(prompts, vec![other.prompt, pasted.prompt]);
}
