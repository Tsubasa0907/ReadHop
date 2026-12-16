import DiskArbitration
import Foundation

final class EjectOperation {
    let semaphore = DispatchSemaphore(value: 0)
    var status: Int32 = 0
    var message = ""
}

private func operation(from context: UnsafeMutableRawPointer?) -> EjectOperation? {
    guard let context else { return nil }
    return Unmanaged<EjectOperation>.fromOpaque(context).takeUnretainedValue()
}

private func fail(
    _ operation: EjectOperation,
    stage: String,
    dissenter: DADissenter?
) {
    operation.status = dissenter.map { DADissenterGetStatus($0) } ?? 1
    if let dissenter, let reason = DADissenterGetStatusString(dissenter) {
        operation.message = "\(stage) failed: \(reason)"
    } else {
        operation.message = "\(stage) failed"
    }
    operation.semaphore.signal()
}

private let ejectCallback: DADiskEjectCallback = { _, dissenter, context in
    guard let operation = operation(from: context) else { return }
    if let dissenter {
        fail(operation, stage: "eject", dissenter: dissenter)
        return
    }
    operation.semaphore.signal()
}

private let unmountCallback: DADiskUnmountCallback = { disk, dissenter, context in
    guard let operation = operation(from: context) else { return }
    if let dissenter {
        fail(operation, stage: "unmount", dissenter: dissenter)
        return
    }
    DADiskEject(disk, DADiskEjectOptions(kDADiskEjectOptionDefault), ejectCallback, context)
}

private func validatedVolumePath(_ argument: String) -> String? {
    let path = URL(fileURLWithPath: argument).standardizedFileURL.path
    guard path.hasPrefix("/Volumes/"), path != "/Volumes" else { return nil }
    return path
}

guard CommandLine.arguments.count == 2,
      let volumePath = validatedVolumePath(CommandLine.arguments[1]) else {
    FileHandle.standardError.write(Data("usage: readhop-eject /Volumes/<device>\n".utf8))
    exit(64)
}

guard let session = DASessionCreate(kCFAllocatorDefault) else {
    FileHandle.standardError.write(Data("could not create Disk Arbitration session\n".utf8))
    exit(70)
}

let queue = DispatchQueue(label: "com.jidu.reader.eject")
DASessionSetDispatchQueue(session, queue)

let volumeURL = URL(fileURLWithPath: volumePath, isDirectory: true) as CFURL
guard let partition = DADiskCreateFromVolumePath(kCFAllocatorDefault, session, volumeURL),
      let wholeDisk = DADiskCopyWholeDisk(partition) else {
    FileHandle.standardError.write(Data("could not resolve the selected volume\n".utf8))
    exit(66)
}

let operation = EjectOperation()
let context = Unmanaged.passRetained(operation).toOpaque()
DADiskUnmount(
    wholeDisk,
    DADiskUnmountOptions(kDADiskUnmountOptionWhole),
    unmountCallback,
    context
)

let result = operation.semaphore.wait(timeout: .now() + 20)
_ = Unmanaged<EjectOperation>.fromOpaque(context).takeRetainedValue()
DASessionSetDispatchQueue(session, nil)

if result == .timedOut {
    FileHandle.standardError.write(Data("eject timed out\n".utf8))
    exit(75)
}
if operation.status != 0 {
    FileHandle.standardError.write(Data("\(operation.message) (\(operation.status))\n".utf8))
    exit(operation.status)
}
