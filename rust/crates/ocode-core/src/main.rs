#![forbid(unsafe_code)]
// Copyright (c) O Code. All rights reserved.
// Licensed under the MIT License. See License.txt in the project root for license information.

use std::io::{self, BufReader, BufWriter, Write};

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let exit_code = if args.first().map(String::as_str) == Some("--rpc") {
        let stdin = io::stdin();
        let stdout = io::stdout();
        let reader = BufReader::new(stdin.lock());
        let writer = BufWriter::new(stdout.lock());
        match ocode_core::run_rpc(reader, writer) {
            Ok(()) => 0,
            Err(error) => {
                eprintln!("ocode-core rpc error: {error}");
                1
            }
        }
    } else {
        let stdout = io::stdout();
        let stderr = io::stderr();
        let mut out = BufWriter::new(stdout.lock());
        let mut err = stderr.lock();
        let code = ocode_core::run_cli(&args, &mut out, &mut err);
        let _ = out.flush();
        let _ = err.flush();
        code
    };
    std::process::exit(exit_code);
}
