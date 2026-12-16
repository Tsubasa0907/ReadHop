import CryptoKit
import Darwin
import Foundation

#if READHOP_HELPER_TESTING
  private let allowTestDestination = true
#else
  private let allowTestDestination = false
#endif

private let supportedExtensions = Set(["epub", "mobi", "azw3", "pdf"])

private struct CopyRequest: Decodable {
  let version: Int
  let sourcePath: String
  let destinationPath: String
  let documentsPath: String
  let sourceHash: String
}

private struct HelperFailure: Error {
  let code: String
}

private func fail(_ code: String) -> Never {
  let payload = try? JSONSerialization.data(
    withJSONObject: ["ok": false, "code": code],
  )
  if let payload {
    FileHandle.standardError.write(payload)
    FileHandle.standardError.write(Data("\n".utf8))
  }
  exit(1)
}

private func sha256File(_ url: URL) throws -> String {
  let handle = try FileHandle(forReadingFrom: url)
  defer { try? handle.close() }
  var hasher = SHA256()
  while true {
    let chunk = try handle.read(upToCount: 1024 * 1024) ?? Data()
    if chunk.isEmpty { break }
    hasher.update(data: chunk)
  }
  return hasher.finalize().map { String(format: "%02x", $0) }.joined()
}

private func validatedPaths(_ request: CopyRequest) throws -> (URL, URL, URL) {
  let fileManager = FileManager.default
  let source = URL(fileURLWithPath: request.sourcePath)
    .resolvingSymlinksInPath().standardizedFileURL
  let documents = URL(fileURLWithPath: request.documentsPath)
    .resolvingSymlinksInPath().standardizedFileURL
  let rawDestination = URL(fileURLWithPath: request.destinationPath).standardizedFileURL
  let destinationParent = rawDestination.deletingLastPathComponent()
    .resolvingSymlinksInPath().standardizedFileURL
  let destination = destinationParent
    .appendingPathComponent(rawDestination.lastPathComponent)
    .standardizedFileURL
  var sourceIsDirectory = ObjCBool(false)
  var documentsIsDirectory = ObjCBool(false)

  guard
    fileManager.fileExists(atPath: source.path, isDirectory: &sourceIsDirectory),
    !sourceIsDirectory.boolValue,
    fileManager.fileExists(atPath: documents.path, isDirectory: &documentsIsDirectory),
    documentsIsDirectory.boolValue,
    allowTestDestination || (
      documents.pathComponents.count == 4 &&
        URL(fileURLWithPath: request.documentsPath).standardizedFileURL.path == documents.path &&
        documents.pathComponents[1] == "Volumes"
    ),
    documents.lastPathComponent.lowercased() == "documents",
    destinationParent.path == documents.path,
    !destination.lastPathComponent.hasPrefix("."),
    supportedExtensions.contains(source.pathExtension.lowercased()),
    supportedExtensions.contains(destination.pathExtension.lowercased()),
    !fileManager.fileExists(atPath: destination.path)
  else {
    throw HelperFailure(code: "DESTINATION_INVALID")
  }

  return (source, destination, documents)
}

private func copyAndVerify(_ request: CopyRequest) throws {
  guard
    request.version == 2,
    request.sourceHash.range(of: "^[0-9a-fA-F]{64}$", options: .regularExpression) != nil
  else {
    throw HelperFailure(code: "REQUEST_INVALID")
  }

  let sourceHash = request.sourceHash.lowercased()
  let (source, destination, documents) = try validatedPaths(request)
  guard try sha256File(source) == sourceHash else {
    throw HelperFailure(code: "SOURCE_CHANGED")
  }

  let partial = documents.appendingPathComponent(
    ".\(destination.lastPathComponent).\(UUID().uuidString).readhop-part",
  )
  let fileManager = FileManager.default
  do {
    try fileManager.copyItem(at: source, to: partial)
    let fileDescriptor = open(partial.path, O_RDONLY)
    guard fileDescriptor >= 0 else {
      throw HelperFailure(code: "COPY_FAILED")
    }
    defer { close(fileDescriptor) }
    guard fsync(fileDescriptor) == 0, try sha256File(partial) == sourceHash else {
      throw HelperFailure(code: "VERIFY_FAILED")
    }
    try fileManager.moveItem(at: partial, to: destination)
    let directoryDescriptor = open(documents.path, O_RDONLY)
    if directoryDescriptor >= 0 {
      _ = fsync(directoryDescriptor)
      close(directoryDescriptor)
    }
  } catch {
    try? fileManager.removeItem(at: partial)
    throw error
  }
}

do {
  let input = FileHandle.standardInput.readDataToEndOfFile()
  guard input.count <= 64 * 1024 else {
    throw HelperFailure(code: "REQUEST_INVALID")
  }
  let request = try JSONDecoder().decode(CopyRequest.self, from: input)
  try copyAndVerify(request)
  FileHandle.standardOutput.write(Data("{\"ok\":true}\n".utf8))
} catch let error as HelperFailure {
  fail(error.code)
} catch {
  fail("COPY_FAILED")
}
