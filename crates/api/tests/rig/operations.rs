//! ´mod:module:operations´
//!
//! Every root operation of the exported schema as a request that validates,
//! for the suites that hold a rule against all of them at once.

use std::collections::HashMap;

use async_graphql::parser::types::{BaseType, Type, TypeKind, TypeSystemDefinition};
use uuid::Uuid;

/// Every operation under `root` (`Query` or `Mutation`), by name and as a
/// request: the required arguments only, each with a value of its type.
pub fn every_operation(root: &str) -> Vec<(String, String)> {
    let sdl = std::fs::read_to_string(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../schema.graphql"),
    )
    .expect("schema.graphql is committed");
    let document = async_graphql::parser::parse_schema(&sdl).expect("the SDL parses");
    let types: HashMap<String, TypeKind> = document
        .definitions
        .into_iter()
        .filter_map(|d| match d {
            TypeSystemDefinition::Type(ty) => Some((ty.node.name.node.to_string(), ty.node.kind)),
            _ => None,
        })
        .collect();
    let Some(TypeKind::Object(object)) = types.get(root) else {
        panic!("the schema has a {root} type");
    };
    let keyword = root.to_lowercase();
    object
        .fields
        .iter()
        .map(|field| {
            let field = &field.node;
            let arguments: Vec<String> = field
                .arguments
                .iter()
                .filter(|a| !a.node.ty.node.nullable && a.node.default_value.is_none())
                .map(|a| format!("{}: {}", a.node.name.node, literal(&a.node.ty.node, &types)))
                .collect();
            let arguments = if arguments.is_empty() {
                String::new()
            } else {
                format!("({})", arguments.join(", "))
            };
            let selection = match types.get(named(&field.ty.node)) {
                Some(TypeKind::Object(_) | TypeKind::Interface(_) | TypeKind::Union(_)) => {
                    " { __typename }"
                }
                _ => "",
            };
            let name = field.name.node.to_string();
            let request = format!("{keyword} {{ {name}{arguments}{selection} }}");
            (name, request)
        })
        .collect()
}

/// The type's name, whatever lists it sits in.
fn named(ty: &Type) -> &str {
    match &ty.base {
        BaseType::List(inner) => named(inner),
        BaseType::Named(name) => name.as_str(),
    }
}

/// A literal of the type, with a filled input object's optional fields
/// left out.
fn literal(ty: &Type, types: &HashMap<String, TypeKind>) -> String {
    let name = match &ty.base {
        BaseType::List(inner) => return format!("[{}]", literal(inner, types)),
        BaseType::Named(name) => name.as_str(),
    };
    match (name, types.get(name)) {
        (_, Some(TypeKind::InputObject(input))) => {
            let fields: Vec<String> = input
                .fields
                .iter()
                .filter(|f| !f.node.ty.node.nullable && f.node.default_value.is_none())
                .map(|f| format!("{}: {}", f.node.name.node, literal(&f.node.ty.node, types)))
                .collect();
            format!("{{{}}}", fields.join(", "))
        }
        (_, Some(TypeKind::Enum(e))) => e.values[0].node.value.node.to_string(),
        ("Int", _) => "1".into(),
        ("Float", _) => "0.5".into(),
        ("Boolean", _) => "false".into(),
        ("UUID", _) => format!("\"{}\"", Uuid::new_v4()),
        ("DateTime", _) => "\"2099-01-01T00:00:00Z\"".into(),
        _ => "\"x\"".into(),
    }
}
