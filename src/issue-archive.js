// Store JPEGs directly. One download avoids browser multi-download limits.
const table=Uint32Array.from({length:256},(_,n)=>{
  for(let i=0;i<8;i++)n=n&1?0xedb88320^(n>>>1):n>>>1
  return n
})
export async function issueArchive(entries){
  const files=[],central=[]
  let offset=0,size=0,count=0
  for await(const [name,blob] of entries){
    const path=new TextEncoder().encode(name)
    let crc=-1
    for(const b of new Uint8Array(await blob.arrayBuffer()))crc=table[(crc^b)&255]^(crc>>>8)
    if(++count>=65535||offset+blob.size+path.length+30>=0xffffffff)throw Error('ZIP容量超過')
    const header=new DataView(new ArrayBuffer(30)),dir=new DataView(new ArrayBuffer(46))
    header.setUint32(0,0x04034b50,true)
    header.setUint16(4,20,true)
    header.setUint16(6,0x800,true)
    header.setUint16(12,33,true)
    header.setUint32(14,~crc,true)
    header.setUint32(18,blob.size,true)
    header.setUint32(22,blob.size,true)
    header.setUint16(26,path.length,true)
    dir.setUint32(0,0x02014b50,true)
    dir.setUint16(4,20,true)
    new Uint8Array(dir.buffer,6,26).set(new Uint8Array(header.buffer,4))
    dir.setUint32(42,offset,true)
    central.push(dir,path)
    size+=46+path.length
    files.push(header,path,blob)
    offset+=30+path.length+blob.size
  }
  const end=new DataView(new ArrayBuffer(22))
  end.setUint32(0,0x06054b50,true)
  end.setUint16(8,count,true)
  end.setUint16(10,count,true)
  end.setUint32(12,size,true)
  end.setUint32(16,offset,true)
  return new Blob([...files,...central,end],{type:'application/zip'})
}
