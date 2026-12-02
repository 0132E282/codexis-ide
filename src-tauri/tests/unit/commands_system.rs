use super::*;

#[test]
fn descendants_follow_the_tree_from_the_root_only() {
    // * 10 is the IDE: 11 and 12 are its shells, 13 a CLI in shell 11; 20 and 21 belong to another app.
    let parents = [(11, 10), (12, 10), (13, 11), (20, 1), (21, 20), (10, 1)];

    assert_eq!(descendants(10, &parents, 10), vec![11, 12, 13]);
    assert!(descendants(99, &parents, 10).is_empty());
}

#[test]
fn descendants_stop_at_the_limit_and_ignore_loops() {
    let parents = [(11, 10), (12, 10), (13, 10), (10, 13)];

    assert_eq!(descendants(10, &parents, 2), vec![11, 12]);
    assert_eq!(descendants(10, &parents, 10), vec![11, 12, 13]);
}
